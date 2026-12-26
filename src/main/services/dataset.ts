/** Scans the dataset root across splits and builds one ImageRecord per DB image. */
import { readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { applyEdits, type Size } from '../../shared/core/imageEdit'
import {
  IMAGE_EXTENSIONS,
  SPLITS,
  SPLIT_DIRS,
  type ClassSet,
  type ImageEdit,
  type ImageRecord,
  type PredBox,
  type Split
} from '../../shared/domain'
import { classNamesOf, mergeClassKeys, parseClassConfigText, parseMaloiText } from '../../shared/core/maloi'
import { parseYoloLabel } from '../../shared/core/yolo'
import { isErrno, readTextIfExists } from './fsutil'
import { imagePathFor, labelPathFor } from './labels'
import { isSafeImageName } from './names'

interface Located {
  split: Split
  imagePath: string
}

const READ_BATCH = 64

/** Image files per split. A name in two splits keeps the first in SPLITS order, with a warning. */
export async function locateImages(root: string, warnings: string[]): Promise<Map<string, Located>> {
  const found = new Map<string, Located>()
  for (const split of SPLITS) {
    const dir = join(root, SPLIT_DIRS[split], 'images')
    for (const file of await listDir(dir)) {
      if (!IMAGE_EXTENSIONS.includes(extname(file).toLowerCase()) || !isSafeImageName(file)) continue
      const prior = found.get(file)
      if (prior) warnings.push(`"${file}" exists in both ${prior.split} and ${split}; using ${prior.split}.`)
      else found.set(file, { split, imagePath: imagePathFor(root, split, file) })
    }
  }
  return found
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch (error) {
    if (isErrno(error, 'ENOENT') || isErrno(error, 'ENOTDIR')) return []
    throw error
  }
}

export interface BuiltRecords {
  records: ImageRecord[]
  warnings: string[]
}

export async function buildRecords(
  root: string,
  dbNames: readonly string[],
  preds: ReadonlyMap<string, PredBox[]>,
  edits: ReadonlyMap<string, EditStep[]> = new Map(),
  /** Version every record starts at. */
  version = 0
): Promise<BuiltRecords> {
  const warnings: string[] = []
  const located = await locateImages(root, warnings)
  const inDb = new Set(dbNames)
  const extras = [...located.keys()].filter((n) => !inDb.has(n)).sort()
  if (extras.length > 0) warnings.push(`${extras.length} image(s) on disk are not in the database (no predictions): e.g. ${extras[0]}`)
  const missing = dbNames.filter((n) => !located.has(n))
  if (missing.length > 0) warnings.push(`${missing.length} image(s) of the database were not found on disk: e.g. ${missing[0]}`)
  const names = [...dbNames, ...extras]
  const records: ImageRecord[] = []
  let skipped = 0
  for (let i = 0; i < names.length; i += READ_BATCH) {
    const batch = await Promise.all(names.slice(i, i + READ_BATCH).map((n) => makeRecord(root, n, located.get(n), fitPreds(preds.get(n) ?? [], edits.get(n)), version)))
    for (const item of batch) {
      records.push(item.record)
      skipped += item.skipped
    }
  }
  if (skipped > 0) warnings.push(`${skipped} unreadable label line(s) were skipped.`)
  return { records, warnings }
}

export type EditStep = { edit: ImageEdit; size: Size }

/** Predictions are normalized to the ORIGINAL image: re-fit them over the image's active edits. */
export function fitPreds(preds: PredBox[], steps: readonly EditStep[] | undefined): PredBox[] {
  return steps && steps.length > 0 ? applyEdits(preds, steps) : preds
}

async function makeRecord(
  root: string,
  name: string,
  loc: Located | undefined,
  preds: PredBox[],
  version: number
): Promise<{ record: ImageRecord; skipped: number }> {
  const split = loc?.split ?? 'pending'
  const base: ImageRecord = { name, split, imagePath: loc?.imagePath ?? null, labelPath: null, gt: [], preds, version }
  if (!loc) return { record: base, skipped: 0 }
  const labelPath = labelPathFor(root, split, name)
  const text = await readTextIfExists(labelPath)
  if (text === null) return { record: base, skipped: 0 }
  const parsed = parseYoloLabel(text)
  return { record: { ...base, labelPath, gt: parsed.boxes }, skipped: parsed.skipped }
}

/** Re-reads where `name` is now (image and label) after an external-looking change such as undo. */
export async function relocate(root: string, record: ImageRecord, split: Split): Promise<ImageRecord> {
  const imagePath = imagePathFor(root, split, record.name)
  const labelPath = labelPathFor(root, split, record.name)
  const text = await readTextIfExists(labelPath)
  const gt = text === null ? [] : parseYoloLabel(text).boxes
  return { ...record, split, imagePath, labelPath: text === null ? null : labelPath, gt, version: record.version + 1 }
}

export async function buildClassSet(
  dbNames: readonly string[],
  maloiPath: string | null,
  configPath: string | null,
  warnings: string[]
): Promise<ClassSet> {
  let names = [...dbNames]
  let groups: ClassSet['groups'] = []
  let focus: number[] = []
  let unfocus: number[] = []
  if (maloiPath) {
    const parsed = parseMaloiText((await readTextIfExists(maloiPath)) ?? '')
    names = parsed.classNames
    groups = parsed.groups
    focus = parsed.focus
    unfocus = parsed.unfocus
    warnings.push(...parsed.warnings)
  }
  const config = configPath ? parseClassConfigText((await readTextIfExists(configPath)) ?? '') : []
  // A run only names the classes it saw; without a .maloi the config names the others.
  if (!maloiPath) {
    classNamesOf(config).forEach((name, id) => {
      if (names[id] === undefined || names[id] === `class ${id}`) names[id] = name
    })
  }
  const merged = mergeClassKeys(names, config)
  warnings.push(...merged.warnings)
  return { classes: merged.classes, groups, focus, unfocus, maloiPath, configPath }
}
