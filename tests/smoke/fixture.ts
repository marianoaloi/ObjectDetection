/**
 * Temp dataset fixture for the smoke tests. The real dataset is READ-ONLY: this module only ever
 * reads from SOURCE_ROOT (copyFileSync with COPYFILE_EXCL into a fresh os.tmpdir() folder) and
 * every write goes to the copy. Set OBJDET_SOURCE_ROOT to point at another dataset; the smoke
 * suites skip when it is missing.
 */
import { createHash } from 'node:crypto'
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const SOURCE_ROOT = resolve(
  process.env.OBJDET_SOURCE_ROOT ?? 'C:\\Users\\maria\\Downloads\\j3\\xxx'
)
export const SOURCE_DB = join(SOURCE_ROOT, 'compare_results.db')

export const sourceAvailable =
  existsSync(SOURCE_DB) &&
  existsSync(join(SOURCE_ROOT, 'images')) &&
  existsSync(join(SOURCE_ROOT, 'labels'))

/**
 * 13 images of run 1, chosen for coverage (checked against the DB: labels on disk = DB rows).
 * Result letters: c = correct/confused rows, m = missed, f = false_positive.
 */
export const FIXTURE_IMAGES: readonly string[] = [
  '00000 (1).jpg', // 1 correct; space and parentheses in the name
  '00000.jpg', // has_label = 0: no label file, 1 false_positive
  '00001.jpg', // has_label = 0: no label file, 2 false_positive
  '00196.jpg', // empty label file ("\n"), no prediction, no box rows
  '00287.jpg', // missed + false_positive
  '00446.jpg', // missed + false_positive
  '00706.jpg', // 1 correct + 2 confused
  '01548.jpg', // 4 confused
  '01551.jpg', // confused + missed
  '01811.jpg', // correct + confused + missed + false_positive
  '02092.jpg', // correct + confused + missed
  'anna-boleyn_0039.jpg', // correct + confused
  // Non-ASCII (Thai) name, NFC on disk and in the DB: 1 correct
  'content45b7fd75_takeout-20240905T002032Z-001.zip5f7ab4567771e1df52b8Takeoutไดรฟ์รูปถาพอองฟอง_1719437035310.jpg'
]

export const UNICODE_IMAGE = FIXTURE_IMAGES[FIXTURE_IMAGES.length - 1]

/** Images of FIXTURE_IMAGES whose label file does not exist (has_label = 0). */
export const NO_LABEL_IMAGES: readonly string[] = ['00000.jpg', '00001.jpg']

export interface Fixture {
  /** Temp dataset root (holds compare_results.db, images/, labels/). */
  root: string
  dbPath: string
  images: readonly string[]
  imagePath(name: string): string
  labelPath(name: string): string
  /** <root>/tmp/<split>/{images,labels}/<file> */
  splitImagePath(split: 'train' | 'R' | 'test', name: string): string
  splitLabelPath(split: 'train' | 'R' | 'test', name: string): string
  journalPath: string
  dispose(): void
}

export interface FixtureOptions {
  /** Keep only the fixture images in the DB copy (default true). False keeps all 2496 rows. */
  trimDb?: boolean
}

export function labelName(image: string): string {
  return `${parse(image).name}.txt`
}

/** True when `child` is `parent` or inside it (after resolving). */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function makeFixture(options: FixtureOptions = {}): Fixture {
  const { trimDb = true } = options
  if (!sourceAvailable) throw new Error(`source dataset not found at ${SOURCE_ROOT}`)
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'objdet-smoke-')))
  // Belt and braces: never let the fixture land inside the real dataset.
  if (isInside(SOURCE_ROOT, root) || !isInside(realpathSync(tmpdir()), root)) {
    throw new Error(`refusing fixture root ${root}`)
  }
  mkdirSync(join(root, 'images'))
  mkdirSync(join(root, 'labels'))
  const copy = (from: string, to: string): void => copyFileSync(from, to, constants.COPYFILE_EXCL)
  for (const name of FIXTURE_IMAGES) {
    copy(join(SOURCE_ROOT, 'images', name), join(root, 'images', name))
    const label = join(SOURCE_ROOT, 'labels', labelName(name))
    if (existsSync(label)) copy(label, join(root, 'labels', labelName(name)))
  }
  const dbPath = join(root, 'compare_results.db')
  copy(SOURCE_DB, dbPath)
  if (trimDb) trimDatabase(dbPath, FIXTURE_IMAGES)

  const fixture: Fixture = {
    root,
    dbPath,
    images: FIXTURE_IMAGES,
    imagePath: (name) => join(root, 'images', name),
    labelPath: (name) => join(root, 'labels', labelName(name)),
    splitImagePath: (split, name) => join(root, 'tmp', split, 'images', name),
    splitLabelPath: (split, name) => join(root, 'tmp', split, 'labels', labelName(name)),
    journalPath: join(root, 'tmp', 'objdet-journal.jsonl'),
    dispose: () => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  return fixture
}

/** Deletes every row of images/boxes not about `keep` and sets runs.n_images. Copy only. */
function trimDatabase(dbPath: string, keep: readonly string[]): void {
  if (resolve(dbPath) === resolve(SOURCE_DB)) throw new Error('refusing to modify the source DB')
  const db = new DatabaseSync(dbPath)
  try {
    const marks = keep.map(() => '?').join(',')
    db.exec('BEGIN')
    db.prepare(`DELETE FROM boxes WHERE image NOT IN (${marks})`).run(...keep)
    db.prepare(`DELETE FROM images WHERE image NOT IN (${marks})`).run(...keep)
    db.exec('UPDATE runs SET n_images = (SELECT COUNT(*) FROM images WHERE images.run_id = runs.id)')
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

export interface DbBoxRow {
  image: string
  result: string
  gt_class_id: number | null
  pred_class_id: number | null
  iou: number
  conf: number | null
  gt_x: number | null
  gt_y: number | null
  gt_w: number | null
  gt_h: number | null
  pred_x: number | null
  pred_y: number | null
  pred_w: number | null
  pred_h: number | null
}

export interface DbImageRow {
  image: string
  n_gt: number
  n_pred: number
  has_label: number
}

/** Files under `root` (relative, '/'-separated) -> sha1, except the DB and the journal. */
export function snapshotTree(root: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else {
        const rel = relative(root, full).split(sep).join('/')
        if (rel === 'compare_results.db' || rel === 'tmp/objdet-journal.jsonl') continue
        out[rel] = createHash('sha1').update(readFileSync(full)).digest('hex')
      }
    }
  }
  walk(root)
  return out
}

/** Reads a DB (read-only) for the expected values the smoke tests compare against. */
export function readDb(dbPath: string, runId = 1): {
  runs: Array<{ id: number; iou_thr: number; n_images: number }>
  images: DbImageRow[]
  boxes: DbBoxRow[]
  /** id -> name, from the gt/pred columns of the run's boxes. */
  classNames: Map<number, string>
} {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const runs = db.prepare('SELECT id, iou_thr, n_images FROM runs ORDER BY id').all() as Array<{
      id: number
      iou_thr: number
      n_images: number
    }>
    const images = db
      .prepare('SELECT image, n_gt, n_pred, has_label FROM images WHERE run_id = ? ORDER BY image')
      .all(runId) as unknown as DbImageRow[]
    const boxes = db
      .prepare('SELECT * FROM boxes WHERE run_id = ? ORDER BY rowid')
      .all(runId) as unknown as DbBoxRow[]
    const names = db
      .prepare(
        `SELECT gt_class_id AS id, gt_class AS name FROM boxes WHERE run_id = ? AND gt_class_id IS NOT NULL
         UNION SELECT pred_class_id, pred_class FROM boxes WHERE run_id = ? AND pred_class_id IS NOT NULL`
      )
      .all(runId, runId) as Array<{ id: number; name: string }>
    return { runs, images, boxes, classNames: new Map(names.map((n) => [n.id, n.name])) }
  } finally {
    db.close()
  }
}
