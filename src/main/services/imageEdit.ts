/**
 * In-place image edits (crop / brightness / contrast / rotate / paint white), ported from VideoEditor's
 * imageOps + imageEdit. Order matters: render everything in memory first (a failure touches
 * nothing), then copy the ORIGINAL bytes to <root>/tmp/bkp/<name> (a numbered name when taken,
 * never overwriting), then write the image atomically, then the label. The journal entry is built
 * here but appended by the caller, which calls `rollback` when the append fails.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { extname, join, parse } from 'node:path'
import sharp, { type OutputInfo, type Sharp } from 'sharp'
import { clampCrop, editBoxes, isNeutralEdit } from '../../shared/core/imageEdit'
import { formatYoloLabel, parseYoloLabel } from '../../shared/core/yolo'
import type { ImageEdit, JournalEntry, PaintStroke, Split } from '../../shared/domain'
import { atomicWriteFile, isErrno, readTextIfExists } from './fsutil'
import { imagePathFor, labelPathFor, writeLabelText } from './labels'
import { newEntry } from './journal'

export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'tiff' | 'avif'

export const BACKUP_RELATIVE = join('tmp', 'bkp')
const QUALITY = 95
/** 100 MP (RGBA raw is ~400 MB); larger files are refused instead of exhausting memory. */
const MAX_INPUT_PIXELS = 100_000_000
const MAX_BACKUP_NAMES = 1000

export interface RawImage {
  readonly data: Buffer
  readonly width: number
  readonly height: number
  readonly channels: 1 | 2 | 3 | 4
}

export function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

const FORMAT_BY_CONTENT: Readonly<Record<string, OutputFormat>> = { jpeg: 'jpeg', png: 'png', webp: 'webp', tiff: 'tiff' }

/** Extension-based format, used only when the content cannot be sniffed. */
export function writableFormat(file: string): OutputFormat {
  const byExt: Record<string, OutputFormat> = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp', '.tif': 'tiff', '.tiff': 'tiff', '.avif': 'avif' }
  const format = byExt[extname(file).toLowerCase()]
  if (format === undefined) throw new Error(`Format not editable: ${extname(file) || file}`)
  return format
}

/** The format the file REALLY has, so the rewrite never changes the encoding behind the user's back. */
export async function detectWritableFormat(data: Buffer, file: string): Promise<OutputFormat> {
  const meta = await sharp(data, { failOn: 'none' })
    .metadata()
    .catch(() => {
      throw new Error(`Not a readable image: ${file}`)
    })
  if (meta.format === 'heif' && meta.compression === 'av1') return 'avif'
  const format = meta.format === undefined ? undefined : FORMAT_BY_CONTENT[meta.format]
  if (format === undefined) throw new Error(`Format not editable: ${extname(file) || file}`)
  return format
}

function toRaw(data: Buffer, info: OutputInfo): RawImage {
  return { data, width: info.width, height: info.height, channels: info.channels as RawImage['channels'] }
}

/** Decodes tolerantly, applies the EXIF orientation, refuses animated files, converts ICC to sRGB. */
export async function loadOriented(source: Buffer): Promise<RawImage> {
  const meta = await sharp(source, { failOn: 'none' }).metadata()
  if ((meta.pages ?? 1) > 1) throw new Error('Animated images are not editable.')
  const pipeline = sharp(source, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).rotate()
  const out = meta.icc === undefined ? pipeline : pipeline.withIccProfile('srgb')
  const { data, info } = await out.raw().toBuffer({ resolveWithObject: true })
  return toRaw(data, info)
}

function fromRaw(image: RawImage): Sharp {
  const { width, height, channels } = image
  return sharp(image.data, { raw: { width, height, channels } })
}

async function realise(pipeline: Sharp): Promise<RawImage> {
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true })
  return toRaw(data, info)
}

export async function encode(image: RawImage, format: OutputFormat): Promise<Buffer> {
  const pipeline = fromRaw(image)
  switch (format) {
    case 'jpeg':
      return pipeline.jpeg({ quality: QUALITY }).toBuffer()
    case 'png':
      return pipeline.png().toBuffer()
    case 'webp':
      return pipeline.webp({ quality: QUALITY }).toBuffer()
    case 'tiff':
      return pipeline.tiff({ quality: QUALITY }).toBuffer()
    default:
      return pipeline.avif({ quality: QUALITY }).toBuffer()
  }
}

/** Rotates by `clockwiseDeg` inside the SAME canvas, black corners. */
async function rotateKeepingCanvas(image: RawImage, clockwiseDeg: number): Promise<RawImage> {
  const black = { r: 0, g: 0, b: 0, alpha: 1 }
  const rotated = await realise(fromRaw(image).rotate(clockwiseDeg, { background: black }))
  const keepW = Math.min(image.width, rotated.width)
  const keepH = Math.min(image.height, rotated.height)
  const padX = image.width - keepW
  const padY = image.height - keepH
  return realise(
    fromRaw(rotated)
      .extract({ left: Math.floor((rotated.width - keepW) / 2), top: Math.floor((rotated.height - keepH) / 2), width: keepW, height: keepH })
      .extend({
        left: Math.floor(padX / 2),
        right: padX - Math.floor(padX / 2),
        top: Math.floor(padY / 2),
        bottom: padY - Math.floor(padY / 2),
        background: black
      })
  )
}

/**
 * The crop dialog's preview model, so what was previewed is what gets written: contrast pivots on
 * mid-grey and brightness adds BRIGHTNESS_GAIN * bright * 255 (renderer CropDialog/adjustments.ts
 * `adjustChannel`): out = (in - 128) * contrast + 128 + gain * bright * 255 = in * contrast + beta.
 */
const BRIGHTNESS_GAIN = 1.164

/** `in * contrast + beta` on the colour channels only (an alpha channel is left alone). */
function linearAdjust(image: RawImage, contrast: number, beta: number): Promise<RawImage> {
  const hasAlpha = image.channels === 2 || image.channels === 4
  const colour = image.channels - (hasAlpha ? 1 : 0)
  const a = [...Array<number>(colour).fill(contrast), ...(hasAlpha ? [1] : [])]
  const b = [...Array<number>(colour).fill(beta), ...(hasAlpha ? [0] : [])]
  return realise(fromRaw(image).linear(a, b))
}

function strokeSvg({ size, points }: PaintStroke): string {
  // A click without a drag is one point, which a polyline would not draw.
  if (points.length === 2) return `<circle cx="${String(points[0])}" cy="${String(points[1])}" r="${String(size / 2)}"/>`
  return (
    `<polyline points="${points.join(' ')}" fill="none" stroke="#fff" stroke-width="${String(size)}" ` +
    'stroke-linecap="round" stroke-linejoin="round"/>'
  )
}

/** Paints the strokes white (smooth edges). Blended by hand so any channel count works, grey and alpha included. */
export async function paintWhite(image: RawImage, strokes: readonly PaintStroke[]): Promise<RawImage> {
  if (strokes.length === 0) return image
  const { width, height, channels } = image
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" fill="#fff">` +
    `${strokes.map(strokeSvg).join('')}</svg>`
  const mask = await sharp(Buffer.from(svg)).ensureAlpha().extractChannel(3).raw().toBuffer()
  const data = Buffer.from(image.data)
  for (let i = 0; i < mask.length; i += 1) {
    const a = mask[i] ?? 0
    if (a === 0) continue
    for (let c = i * channels; c < (i + 1) * channels; c += 1) {
      const v = data[c] ?? 0
      data[c] = Math.round(v + ((255 - v) * a) / 255)
    }
  }
  return { data, width, height, channels }
}

async function adjust(image: RawImage, edit: ImageEdit): Promise<RawImage> {
  const contrast = edit.contrast ?? 1
  const beta = 128 * (1 - contrast) + BRIGHTNESS_GAIN * (edit.bright ?? 0) * 255
  let out = image
  if (contrast !== 1 || beta !== 0) out = await linearAdjust(out, contrast, beta)
  out = await paintWhite(out, edit.paint ?? [])
  // `transpose` is stored as -slider degrees and the slider is clockwise.
  const clockwise = -(edit.transpose ?? 0)
  if (clockwise % 360 !== 0) out = await rotateKeepingCanvas(out, clockwise)
  return out
}

/** Legacy rule: with a crop no adjustment is applied; otherwise brightness/contrast then rotation. Paint goes with both. */
export async function applyEdit(image: RawImage, edit: ImageEdit): Promise<RawImage> {
  if (isNeutralEdit(edit)) throw new Error('Nothing to apply: the edit is neutral.')
  if (edit.crop === null) return adjust(image, edit)
  const rect = clampCrop(edit.crop, image)
  if (rect === null) throw new Error('The crop rectangle is outside the image.')
  const painted = await paintWhite(image, edit.paint ?? [])
  return realise(fromRaw(painted).extract({ left: rect.x, top: rect.y, width: rect.w, height: rect.h }))
}

/** Writes `data` to the first free <bkpDir>/<name>, <stem> (1)<ext>, ... and returns that path. */
async function createBackup(root: string, name: string, data: Buffer): Promise<string> {
  const dir = join(root, BACKUP_RELATIVE)
  await mkdir(dir, { recursive: true })
  const { name: stem, ext } = parse(name)
  for (let n = 0; n < MAX_BACKUP_NAMES; n += 1) {
    const target = join(dir, n === 0 ? name : `${stem} (${n})${ext}`)
    try {
      await writeFile(target, data, { flag: 'wx' })
      return target
    } catch (error) {
      if (!isErrno(error, 'EEXIST')) throw error
    }
  }
  throw new Error(`Too many backups named like "${name}".`)
}

export interface AppliedEdit {
  entry: JournalEntry
  /** Puts the original image and label back (used when the journal append fails). */
  rollback: () => Promise<void>
}

interface Rendered {
  original: Buffer
  output: Buffer
  size: { width: number; height: number }
}

async function render(imagePath: string, edit: ImageEdit): Promise<Rendered> {
  const original = await readFile(imagePath).catch((error: unknown) => {
    if (isErrno(error, 'ENOENT')) throw new Error('The image file was not found on disk.')
    throw error
  })
  const format = await detectWritableFormat(original, imagePath)
  const raw = await loadOriented(original)
  const output = await encode(await applyEdit(raw, edit), format)
  return { original, output, size: { width: raw.width, height: raw.height } }
}

async function restoreLabelText(path: string, before: string | null): Promise<void> {
  if (before === null) await unlink(path).catch(() => undefined)
  else await writeLabelText(path, before)
}

/** Edits `name` (currently in `split`) in place. Nothing is touched when rendering or validation fails. */
export async function applyImageEdit(root: string, split: Split, name: string, edit: ImageEdit): Promise<AppliedEdit> {
  const imagePath = imagePathFor(root, split, name)
  const labelPath = labelPathFor(root, split, name)
  const { original, output, size } = await render(imagePath, edit)
  const before = await readTextIfExists(labelPath)
  // Brightness / contrast / paint alone do not move boxes: then the label file is left exactly as it is.
  const movesBoxes = edit.crop !== null || (edit.transpose ?? 0) % 360 !== 0
  const after = before === null || !movesBoxes ? undefined : formatYoloLabel(editBoxes(parseYoloLabel(before).boxes, size, edit))
  const backupPath = await createBackup(root, name, original)
  const rollback = async (): Promise<void> => {
    await atomicWriteFile(imagePath, original)
    if (before !== null) await restoreLabelText(labelPath, before)
    await unlink(backupPath).catch(() => undefined)
  }
  try {
    await atomicWriteFile(imagePath, output)
    if (after !== undefined) await writeLabelText(labelPath, after)
  } catch (error) {
    await rollback().catch((rollbackError: unknown) => {
      throw new Error(
        `Writing the edited image failed (${String(error)}) and putting the original back failed too ` +
          `(${String(rollbackError)}). The original is kept in ${backupPath}.`
      )
    })
    throw error
  }
  // An untouched label is still recorded (after === before) so undo can check it was not changed since.
  const label = before === null ? {} : { labelPath, before, after: after ?? before }
  const entry = newEntry({ kind: 'edit', name, edit, size, backupPath, writtenSha: sha256Hex(output), ...label })
  return { entry, rollback }
}
