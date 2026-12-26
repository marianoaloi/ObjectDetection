/**
 * The IPC contract between renderer and main. The preload exposes `window.api: ObjDetApi`
 * (contextBridge); each method maps 1:1 to an `ipcMain.handle` channel in IPC_CHANNELS
 * (onCreateProgress is the one event, sent by main).
 *
 * Main validates every request at the boundary (zod) and never trusts renderer paths: a path the
 * renderer sends must be one main itself handed out (picked in a dialog, or inside the open root).
 */
import type {
  DatasetSnapshot,
  ImageRecord,
  JournalEntry,
  SessionState,
  Split,
  GtBox,
  ImageEdit
} from './domain'

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenDatasetRequest {
  /** Dataset root: the folder holding compare_results.db, images/ and labels/. */
  root: string
  /** Optional .maloi file for class names / groups. Without it, names come from the DB. */
  maloiPath?: string | null
  /** Optional VideoEditor-style config.config for per-class keys. */
  configPath?: string | null
  /** Run to show; default = the latest run in the DB. */
  runId?: number | null
}

export interface MoveRequest {
  /** Image name (DB key). */
  name: string
  /** Destination split. Moving to the split it is already in is a no-op. */
  to: Split
}

export interface SaveLabelRequest {
  name: string
  /** The new ground truth; written as a YOLO label file (class x y w h, 6 decimals). */
  gt: GtBox[]
}

export interface EditImageRequest {
  /** Image name (DB key); the image is edited where it is now (any split). */
  name: string
  /** Must not be neutral. */
  edit: ImageEdit
}

/** What a config.config says about the model: used by "Create database". */
export interface ModelConfig {
  /** Class names by id. */
  classNames: string[]
  /** Absolute path of its "onnxModel". */
  modelPath: string
}

export interface CreateDatabaseRequest {
  /** Dataset folder with images/ and labels/; compare_results.db is created (or gets a new run) there. */
  root: string
  /** The config.config with the class names and the ONNX model. */
  configPath: string
  /** Minimum confidence of a detection, 0..1. */
  conf: number
  /** Minimum IoU to pair a label box with a detection, 0..1. */
  iouThr: number
}

export interface CreateProgress {
  done: number
  total: number
}

export interface CreateDatabaseResult {
  runId: number
  nImages: number
  /** Non-fatal problems (unreadable images, class count mismatch, ...). */
  warnings: string[]
}

export interface UndoResult {
  /** The entry that was reverted, or null when there was nothing to undo. */
  undone: JournalEntry | null
  /** The image as it is after the undo, or null when there was nothing to undo. */
  record: ImageRecord | null
}

export interface ObjDetApi {
  /** Native folder picker. Resolves to the absolute path, or null when cancelled. */
  pickFolder(title: string): Promise<string | null>
  /** Native single-file picker. Resolves to the absolute path, or null when cancelled. */
  pickFile(title: string, filters: FileFilter[]): Promise<string | null>
  /** Opens (or re-opens) a dataset; replaces whatever was open. */
  openDataset(request: OpenDatasetRequest): Promise<DatasetSnapshot>
  /** Moves the image AND its label into the destination split (journaled, never overwrites). */
  moveImage(request: MoveRequest): Promise<ImageRecord>
  /** Rewrites the image's label file atomically (journaled: the old text is kept for undo). */
  saveLabel(request: SaveLabelRequest): Promise<ImageRecord>
  /**
   * Crops / adjusts / rotates / paints the image IN PLACE (original bytes kept in <root>/tmp/bkp, journaled
   * as 'edit'), and re-fits its label boxes; the returned record also has the predictions re-fitted.
   */
  editImage(request: EditImageRequest): Promise<ImageRecord>
  /** Reverts the latest not-yet-undone move, label edit or image edit of the open dataset. */
  undo(): Promise<UndoResult>
  /** The journal of the open dataset, oldest first. */
  journal(): Promise<JournalEntry[]>
  /** Class names and ONNX model of a config.config picked by the user; rejects when unusable. */
  readModelConfig(configPath: string): Promise<ModelConfig>
  /** Detects every image with the ONNX model and adds the comparison to compare_results.db; null when cancelled. */
  createDatabase(request: CreateDatabaseRequest): Promise<CreateDatabaseResult | null>
  /** Stops the running createDatabase (nothing is written). */
  cancelCreateDatabase(): Promise<void>
  /** Progress of createDatabase; returns the unsubscribe function. */
  onCreateProgress(listener: (progress: CreateProgress) => void): () => void
  loadSession(): Promise<SessionState | null>
  saveSession(state: SessionState): Promise<void>
}

/** Channel name per API method. */
export const IPC_CHANNELS = {
  pickFolder: 'objdet:pickFolder',
  pickFile: 'objdet:pickFile',
  openDataset: 'objdet:openDataset',
  moveImage: 'objdet:moveImage',
  saveLabel: 'objdet:saveLabel',
  editImage: 'objdet:editImage',
  undo: 'objdet:undo',
  journal: 'objdet:journal',
  readModelConfig: 'objdet:readModelConfig',
  createDatabase: 'objdet:createDatabase',
  cancelCreateDatabase: 'objdet:cancelCreateDatabase',
  onCreateProgress: 'objdet:createProgress',
  loadSession: 'objdet:loadSession',
  saveSession: 'objdet:saveSession'
} as const satisfies Record<keyof ObjDetApi, string>

/**
 * Custom scheme that serves dataset images to <img>/Konva. Main registers it as privileged and
 * only serves image files inside the open dataset root (path-gated, see imageUrl.ts).
 */
export const IMAGE_SCHEME = 'odimg'
