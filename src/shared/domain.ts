/**
 * Domain types shared by main, preload and renderer. Pure types and constants only: no imports
 * of node or electron, so the renderer can use this file too.
 *
 * A "dataset root" is the folder that holds compare_results.db, images/ and labels/ (for example
 * C:\Users\maria\Downloads\j3\xxx). Triage moves an image AND its label together into
 * <root>/tmp/<split>/images and <root>/tmp/<split>/labels.
 */
import type { ClassExpr } from './core/classExpr'

/** Where an image lives now. 'pending' = still in <root>/images (not yet triaged). */
export type Split = 'pending' | 'train' | 'R' | 'test' | 'validation'

export const SPLITS: readonly Split[] = ['pending', 'train', 'R', 'test', 'validation']

/** Folder of each split, relative to the dataset root. Each holds images/ and labels/. */
export const SPLIT_DIRS: Readonly<Record<Split, string>> = {
  pending: '.',
  train: 'tmp/train',
  R: 'tmp/R',
  test: 'tmp/test',
  validation: 'tmp/validation'
}

/** Human labels for the UI. */
export const SPLIT_LABELS: Readonly<Record<Split, string>> = {
  pending: 'Pending',
  train: 'Train (OK)',
  R: 'R (reinforce)',
  test: 'Test',
  validation: 'Validation'
}

/** Image extensions the dataset scan accepts (same set as compare_labels.py). */
export const IMAGE_EXTENSIONS: readonly string[] = ['.jpg', '.jpeg', '.png', '.bmp', '.webp', '.tiff']

/** Outcome of one comparison row, exactly the `boxes.result` values of compare_results.db. */
export type BoxResult = 'correct' | 'confused' | 'missed' | 'false_positive'

/** Normalized YOLO box: centre x, centre y, width, height, all in 0..1. */
export interface XYWH {
  x: number
  y: number
  w: number
  h: number
}

/** A ground-truth box (one line of a YOLO label file). `id` is a UI identity, not stored. */
export interface GtBox extends XYWH {
  id: string
  classId: number
}

/** A model prediction from compare_results.db. `id` is a UI identity, not stored. */
export interface PredBox extends XYWH {
  id: string
  classId: number
  conf: number
}

/**
 * One comparison row: a GT box paired with a prediction ('correct' / 'confused'), a GT box with
 * no prediction ('missed'), or a prediction with no GT box ('false_positive').
 */
export interface MatchRow {
  result: BoxResult
  gt: GtBox | null
  pred: PredBox | null
  /** IoU of the pair; 0 for 'missed' and 'false_positive'. */
  iou: number
}

/** A detection class. `id` is its 0-based position in the .maloi "classes" list. */
export interface ClassInfo {
  id: number
  name: string
  /** Optional single-key shortcut (from a VideoEditor-style config.config), e.g. "S". */
  key?: string
}

/** A named .maloi "group": a boolean expression over class ids, e.g. "(6 || 7) && !(1 || 2)". */
export interface ClassGroup {
  name: string
  /** Canonical text of the expression. */
  expr: string
  ast: ClassExpr
}

/** One row of the `runs` table. */
export interface RunInfo {
  id: number
  created: string
  weights: string
  conf: number
  iouThr: number
  nImages: number
}

/** One image of the run, with where it is now on disk. */
export interface ImageRecord {
  /** File name as stored in compare_results.db, e.g. "00001 (1).jpg". Unique key. */
  name: string
  split: Split
  /** Absolute path of the image now, or null when it is in the DB but not found on disk. */
  imagePath: string | null
  /** Absolute path of the label file now, or null when there is none. */
  labelPath: string | null
  /** Ground truth as read from the label file on disk (source of truth, may have been edited). */
  gt: GtBox[]
  /** Predictions of the selected run, from compare_results.db. */
  preds: PredBox[]
  /** Bumped when the image or label changes on disk, to bust caches (image URL, memoized matches). */
  version: number
}

/** The loaded class set: from a .maloi file (names, groups, focus) plus optional config.config keys. */
export interface ClassSet {
  classes: ClassInfo[]
  groups: ClassGroup[]
  focus: number[]
  unfocus: number[]
  /** The .maloi file it came from, or null when the names came from compare_results.db. */
  maloiPath: string | null
  /** The config.config file the keys came from, or null. */
  configPath: string | null
}

/** Everything the renderer needs after opening a dataset. */
export interface DatasetSnapshot {
  root: string
  dbPath: string
  runs: RunInfo[]
  runId: number
  /** IoU threshold of the selected run: the renderer re-matches with it after a label edit. */
  iouThr: number
  classSet: ClassSet
  images: ImageRecord[]
  /** Non-fatal problems found while opening (missing files, skipped label lines, ...). */
  warnings: string[]
}

/** One brush stroke painted white, in pixels of the image as displayed (before the edit). */
export interface PaintStroke {
  /** Brush diameter. */
  size: number
  /** x0, y0, x1, y1, ...: at least one point; may go past the image edges. */
  points: number[]
}

/**
 * An image edit from the crop dialog, with the scales of VideoEditor's CropResult. null = unchanged.
 * Legacy rule (VideoEditor imageOps.applyEdit): with a crop ONLY the crop is applied; without one,
 * brightness/contrast and then the rotation are applied, the rotation keeping the canvas size
 * (black corners). Paint combines with both: it is applied after brightness/contrast (so it stays
 * pure white) and before the crop or the rotation. It never moves boxes. Pixel values are of the image as displayed (EXIF orientation applied).
 */
export interface ImageEdit {
  /** Integer source pixels; x, y >= 0, w, h >= 1, inside the image. */
  crop: { x: number; y: number; w: number; h: number } | null
  /** -1..1 (slider / 255). Output = in * contrast + bright * 255, clamped. */
  bright: number | null
  /** -4..4, 1 = neutral (slider / 100). */
  contrast: number | null
  /** -slider degrees: -180..180, a multiple of 45. Positive = counter-clockwise on screen. */
  transpose: number | null
  /** Details painted white so the training ignores them; absent = none. */
  paint?: PaintStroke[]
}

/** One entry of the append-only journal at <root>/tmp/objdet-journal.jsonl. */
export interface JournalEntry {
  id: string
  /** ISO timestamp. */
  at: string
  kind: 'move' | 'label' | 'undo' | 'edit'
  /** Image name (DB key). */
  name: string
  /** For 'move': split before and after. */
  from?: Split
  to?: Split
  /** For 'move': every file actually moved, absolute paths, in order. */
  files?: Array<{ from: string; to: string }>
  /** For 'edit': what was applied, the image size before it, and where the original bytes are. */
  edit?: ImageEdit
  size?: { width: number; height: number }
  backupPath?: string
  /** For 'edit': sha256 (hex) of the bytes written, so undo only restores over our own result. */
  writtenSha?: string
  /** For 'label' (and 'edit', whose boxes move with the image): the label file, its text before (null = did not exist) and after. */
  labelPath?: string
  before?: string | null
  after?: string
  /** For 'undo': id of the entry it reverted. */
  undoes?: string
}

/** What the renderer persists between launches (in the app's userData, not in the dataset). */
export interface SessionState {
  root: string | null
  maloiPath: string | null
  configPath: string | null
  runId: number | null
  /** Name of the image that was current, to resume at the same place. */
  currentName: string | null
  /** Serialized ReviewFilters (renderer-owned shape; main stores it opaquely). */
  filters: unknown
  panelCount: number
}
