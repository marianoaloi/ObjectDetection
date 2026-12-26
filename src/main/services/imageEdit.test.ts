import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ImageEdit, ImageRecord } from '../../shared/domain'
import { PathApprovals } from './approvals'
import { applyEdit, paintWhite, type RawImage } from './imageEdit'
import { readJournal } from './journal'
import { makeDatasetRoot, makeTempDir } from './testSupport'
import { Workspace } from './workspace'

const NEUTRAL: ImageEdit = { crop: null, bright: null, contrast: null, transpose: null }
/** 100x60 image, centred crop of 50x30: GT a.txt (0.5,0.5,0.2,0.2) = px 40..60 x 24..36. */
const CROP: ImageEdit = { ...NEUTRAL, crop: { x: 25, y: 15, w: 50, h: 30 } }
const LABEL_A = '1 0.5 0.5 0.2 0.2\n'

let root: string
let userData: string
let approvals: PathApprovals
let ws: Workspace
let original: Buffer

const imageA = (): string => join(root, 'images', 'a.jpg')
const labelA = (): string => join(root, 'labels', 'a.txt')
const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

async function fresh(): Promise<Workspace> {
  const w = new Workspace(approvals)
  await w.openDataset({ root })
  return w
}

/** Opens the dataset again in a new Workspace (as a relaunch would) and returns `name`'s record. */
async function reopened(name: string): Promise<ImageRecord | undefined> {
  const snap = await new Workspace(approvals).openDataset({ root })
  return snap.images.find((i) => i.name === name)
}

beforeEach(async () => {
  root = makeDatasetRoot()
  userData = makeTempDir('objdet-ud-')
  original = await sharp({ create: { width: 100, height: 60, channels: 3, background: '#888' } }).jpeg().toBuffer()
  writeFileSync(imageA(), original)
  approvals = await PathApprovals.load(join(userData, 'approvals.json'))
  await approvals.approve(root)
  ws = await fresh()
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

describe('Workspace.editImage', () => {
  it('crops the file in place, keeps the format, backs up the original and re-fits label and preds', async () => {
    const rec = await ws.editImage({ name: 'a.jpg', edit: CROP })

    const meta = await sharp(readFileSync(imageA())).metadata()
    expect(meta.format).toBe('jpeg')
    expect([meta.width, meta.height]).toEqual([50, 30])

    expect(readFileSync(join(root, 'tmp', 'bkp', 'a.jpg')).equals(original)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe('1 0.500000 0.500000 0.400000 0.400000\n')

    const journal = await readJournal(root)
    expect(journal.map((e) => e.kind)).toEqual(['edit'])
    expect(journal[0]).toMatchObject({
      name: 'a.jpg',
      edit: CROP,
      size: { width: 100, height: 60 },
      before: LABEL_A,
      after: '1 0.500000 0.500000 0.400000 0.400000\n',
      writtenSha: sha(readFileSync(imageA()))
    })

    expect(rec.version).toBe(1)
    expect(rec.gt).toHaveLength(1)
    expect(rec.gt[0]).toMatchObject({ classId: 1 })
    expect(rec.gt[0]?.w).toBeCloseTo(0.4, 6)
    // pred (0.1,0.1) is outside the crop and dropped; (0.5,0.5,0.2,0.2) becomes (0.5,0.5,0.4,0.4)
    expect(rec.preds).toHaveLength(1)
    expect(rec.preds[0]).toMatchObject({ classId: 1, conf: 0.5 })
    expect(rec.preds[0]?.x).toBeCloseTo(0.5, 6)
    expect(rec.preds[0]?.w).toBeCloseTo(0.4, 6)
    expect(rec.preds[0]?.h).toBeCloseTo(0.4, 6)
  })

  it('a brightness-only edit keeps size and boxes', async () => {
    const rec = await ws.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, bright: 0.2 } })
    const meta = await sharp(readFileSync(imageA())).metadata()
    expect([meta.width, meta.height]).toEqual([100, 60])
    expect(readFileSync(imageA()).equals(original)).toBe(false)
    expect(rec.preds.map((p) => p.conf)).toEqual([0.9, 0.5])
    expect(rec.gt[0]?.w).toBeCloseTo(0.2, 6)
  })

  it('brightness / contrast only leave the label file exactly as it was', async () => {
    writeFileSync(labelA(), '1 0.5 0.5 0.2 0.2 extra stuff\n')
    await fresh().then((w) => w.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, bright: 0.1, contrast: 1.2 } }))
    expect(readFileSync(labelA(), 'utf8')).toBe('1 0.5 0.5 0.2 0.2 extra stuff\n')
    const [entry] = await readJournal(root)
    expect(entry?.after).toBe(entry?.before)
    // and the edit can be undone
    const undone = await fresh().then((w) => w.undo())
    expect(undone).toBeDefined()
    expect(readFileSync(imageA()).equals(original)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe('1 0.5 0.5 0.2 0.2 extra stuff\n')
  })

  it('writes the colours the crop dialog previewed (contrast pivots on mid-grey)', async () => {
    const white = await sharp({ create: { width: 100, height: 60, channels: 3, background: '#ffffff' } }).png().toBuffer()
    writeFileSync(imageA(), white)
    await fresh().then((w) => w.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, contrast: 0.5 } }))
    const { channels } = await sharp(readFileSync(imageA())).stats()
    // preview: (255 - 128) * 0.5 + 128 = 191.5
    expect(channels[0]?.mean).toBeGreaterThan(189)
    expect(channels[0]?.mean).toBeLessThan(194)
  })

  it('edits an image without a label and writes none', async () => {
    writeFileSync(join(root, 'images', 'c.jpg'), original)
    await ws.editImage({ name: 'c.jpg', edit: CROP })
    expect(existsSync(join(root, 'labels', 'c.txt'))).toBe(false)
    const [entry] = await readJournal(root)
    expect(entry?.labelPath).toBeUndefined()
    expect(entry?.after).toBeUndefined()
  })

  it.each([
    ['a neutral edit', NEUTRAL, /neutral/],
    ['a crop outside the image', { ...NEUTRAL, crop: { x: 100, y: 0, w: 10, h: 10 } }, /outside/]
  ])('rejects %s and touches nothing', async (_what, edit, message) => {
    await expect(ws.editImage({ name: 'a.jpg', edit })).rejects.toThrow(message)
    expect(readFileSync(imageA()).equals(original)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe(LABEL_A)
    expect(existsSync(join(root, 'tmp', 'bkp'))).toBe(false)
    expect(await readJournal(root)).toEqual([])
  })

  it('rolls the image and label back when the journal cannot be written', async () => {
    mkdirSync(join(root, 'tmp', 'objdet-journal.jsonl'), { recursive: true })
    await expect(ws.editImage({ name: 'a.jpg', edit: CROP })).rejects.toThrow(/journal/)
    expect(readFileSync(imageA()).equals(original)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe(LABEL_A)
  })

  it('never overwrites an older backup', async () => {
    await ws.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, bright: 0.1 } })
    const first = readFileSync(imageA())
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    expect(readFileSync(join(root, 'tmp', 'bkp', 'a.jpg')).equals(original)).toBe(true)
    expect(readFileSync(join(root, 'tmp', 'bkp', 'a (1).jpg')).equals(first)).toBe(true)
  })
})

describe('undo of an edit', () => {
  it('restores the exact original bytes, label and predictions; the backup is kept', async () => {
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    const res = await ws.undo()
    expect(res.undone?.kind).toBe('edit')
    expect(readFileSync(imageA()).equals(original)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe(LABEL_A)
    expect(res.record?.preds.map((p) => p.conf)).toEqual([0.9, 0.5])
    expect(res.record?.preds[1]?.w).toBeCloseTo(0.2, 6)
    expect(existsSync(join(root, 'tmp', 'bkp', 'a.jpg'))).toBe(true)
    expect((await readJournal(root)).map((e) => e.kind)).toEqual(['edit', 'undo'])
  })

  it('works after reopening the dataset', async () => {
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    const res = await (await fresh()).undo()
    expect(res.undone?.kind).toBe('edit')
    expect(readFileSync(imageA()).equals(original)).toBe(true)
  })

  it('is refused, touching nothing, when the image was changed after the edit', async () => {
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    const label = readFileSync(labelA(), 'utf8')
    const other = await sharp({ create: { width: 50, height: 30, channels: 3, background: '#123' } }).jpeg().toBuffer()
    writeFileSync(imageA(), other)
    await expect(ws.undo()).rejects.toThrow(/changed since the edit/)
    expect(readFileSync(imageA()).equals(other)).toBe(true)
    expect(readFileSync(labelA(), 'utf8')).toBe(label)
    expect((await readJournal(root)).map((e) => e.kind)).toEqual(['edit'])
  })

  it('is refused when the label was changed after the edit', async () => {
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    const edited = readFileSync(imageA())
    writeFileSync(labelA(), '0 0.5 0.5 0.1 0.1\n')
    await expect(ws.undo()).rejects.toThrow(/label/)
    expect(readFileSync(imageA()).equals(edited)).toBe(true)
  })
})

describe('reopening re-fits predictions over the active edits only', () => {
  it('applies a kept edit and ignores an undone one', async () => {
    await ws.editImage({ name: 'a.jpg', edit: CROP })
    let a = await reopened('a.jpg')
    expect(a?.preds).toHaveLength(1)
    expect(a?.preds[0]?.w).toBeCloseTo(0.4, 6)

    // second edit (rotation on the 50x30 crop), then undo it: only the crop stays active
    await ws.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, transpose: 180 } })
    await ws.undo()
    a = await reopened('a.jpg')
    expect(a?.preds).toHaveLength(1)
    expect(a?.preds[0]?.x).toBeCloseTo(0.5, 6)
    expect(a?.preds[0]?.w).toBeCloseTo(0.4, 6)

    await ws.undo()
    a = await reopened('a.jpg')
    expect(a?.preds.map((p) => p.conf)).toEqual([0.9, 0.5])
    expect(a?.preds[1]?.w).toBeCloseTo(0.2, 6)
  })

  it('re-fits a rotation on reopen', async () => {
    // 90 cw on 100x60, pred (0.5,0.5,0.2,0.2) = 20x12 px about the centre: becomes 12x20 px
    await ws.editImage({ name: 'a.jpg', edit: { ...NEUTRAL, transpose: -90 } })
    const a = await reopened('a.jpg')
    const centre = a?.preds.find((p) => p.conf === 0.5)
    expect(centre?.x).toBeCloseTo(0.5, 6)
    expect(centre?.w).toBeCloseTo(0.12, 6)
    expect(centre?.h).toBeCloseTo(20 / 60, 6)
  })
})

describe('painting white', () => {
  const grey = (channels: RawImage['channels'], value = 100): RawImage => ({
    data: Buffer.alloc(40 * 20 * channels, value), width: 40, height: 20, channels
  })
  const at = (img: RawImage, x: number, y: number): number[] => {
    const i = (y * img.width + x) * img.channels
    return [...img.data.subarray(i, i + img.channels)]
  }
  const LINE = { size: 6, points: [5, 10, 20, 10] }
  const DOT = { size: 6, points: [32, 10] }

  it('paints lines and single clicks, only under the brush, and keeps the input buffer', async () => {
    const source = grey(3)
    const out = await paintWhite(source, [LINE, DOT])
    expect(at(out, 12, 10)).toEqual([255, 255, 255])
    expect(at(out, 32, 10)).toEqual([255, 255, 255])
    expect(at(out, 12, 15)).toEqual([100, 100, 100])
    expect(at(out, 27, 10)).toEqual([100, 100, 100])
    expect(at(source, 12, 10)).toEqual([100, 100, 100])
  })

  it.each([1, 2, 4] as const)('works with %i channels', async (channels) => {
    const out = await paintWhite(grey(channels), [LINE])
    expect(out.channels).toBe(channels)
    expect(at(out, 12, 10)).toEqual(Array(channels).fill(255))
    expect(at(out, 12, 2)).toEqual(Array(channels).fill(100))
  })

  it('stays white when the image is darkened, and follows the crop and the rotation', async () => {
    const dark = await applyEdit(grey(3), { ...NEUTRAL, bright: -0.2, paint: [DOT] })
    expect(at(dark, 32, 10)).toEqual([255, 255, 255])
    expect(at(dark, 5, 10)[0]).toBeLessThan(100)
    const cropped = await applyEdit(grey(3), { ...NEUTRAL, crop: { x: 25, y: 5, w: 15, h: 10 }, paint: [DOT] })
    expect([cropped.width, cropped.height]).toEqual([15, 10])
    expect(at(cropped, 7, 5)).toEqual([255, 255, 255])
    const turned = await applyEdit(grey(3), { ...NEUTRAL, transpose: -180, paint: [DOT] })
    expect(at(turned, 7, 9)).toEqual([255, 255, 255])
    expect(at(turned, 32, 10)).toEqual([100, 100, 100])
  })

  it('writes the file, leaves the label alone, and undo brings the original back', async () => {
    const edit: ImageEdit = { ...NEUTRAL, paint: [{ size: 20, points: [20, 30, 50, 30] }] }
    const rec = await ws.editImage({ name: 'a.jpg', edit })
    const { data, info } = await sharp(readFileSync(imageA())).raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([100, 60])
    expect(data[(30 * 100 + 35) * info.channels]).toBeGreaterThan(250)
    expect(data[(5 * 100 + 90) * info.channels]).toBeLessThan(145)
    expect(readFileSync(labelA(), 'utf8')).toBe(LABEL_A)
    expect(rec.gt).toHaveLength(1)
    expect((await readJournal(root))[0]?.edit).toEqual(edit)
    await ws.undo()
    expect(readFileSync(imageA()).equals(original)).toBe(true)
  })
})
