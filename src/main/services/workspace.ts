/** The one open dataset: root, records by name, run, IoU. All file mutations go through here. */
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type DatasetSnapshot,
  type ImageRecord,
  type JournalEntry,
  type PredBox,
  type Split
} from '../../shared/domain'
import type { EditImageRequest, MoveRequest, OpenDatasetRequest, SaveLabelRequest, UndoResult } from '../../shared/ipc'
import { isNeutralEdit } from '../../shared/core/imageEdit'
import { formatYoloLabel, parseYoloLabel } from '../../shared/core/yolo'
import type { PathApprovals } from './approvals'
import { buildClassSet, buildRecords, fitPreds, relocate } from './dataset'
import { readTextIfExists } from './fsutil'
import { applyImageEdit } from './imageEdit'
import { activeEdits, appendJournal, latestUndoable, newEntry, readJournal } from './journal'
import { labelPathFor, writeLabelText } from './labels'
import { moveImageFiles } from './mover'
import { DB_FILE, checkFileWithExtension, checkRoot } from './pathChecks'
import { ResultsDb } from './resultsDb'
import { undoEdit, undoLabel, undoMove } from './undo'

interface Open {
  root: string
  runId: number
  classCount: number
  /** When the run's detection was made (ms); image edits up to then are already in its predictions. */
  detectedAt: number
  /** Predictions as stored in compare_results.db (normalized to the original images). */
  rawPreds: ReadonlyMap<string, PredBox[]>
  records: Map<string, ImageRecord>
}

export class Workspace {
  private open: Open | null = null
  /** Highest record version handed out: opening again starts above it, so an image URL never repeats (the page caches by URL). */
  private lastVersion = -1
  private tail: Promise<unknown> = Promise.resolve()

  /** Serial queue: each mutation starts after the previous one settled; failures do not break the chain. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task)
    this.tail = run.catch(() => undefined)
    return run
  }

  /** Runs a job that must not overlap any change to the dataset files. */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    return this.serial(task)
  }

  constructor(private readonly approvals: PathApprovals) {}

  /** Root of the open dataset (for the image protocol gate), or null. */
  get root(): string | null {
    return this.open?.root ?? null
  }

  private require(): Open {
    if (!this.open) throw new Error('No dataset is open.')
    return this.open
  }

  private record(name: string): ImageRecord {
    const record = this.require().records.get(name)
    if (!record) throw new Error(`Unknown image "${name}".`)
    return record
  }

  private store(record: ImageRecord): ImageRecord {
    this.require().records.set(record.name, record)
    this.lastVersion = Math.max(this.lastVersion, record.version)
    return record
  }

  private approved(path: string, what: string): void {
    if (!this.approvals.isApproved(path)) {
      throw new Error(`${what} was not chosen in a file picker, so it is not allowed: ${path}`)
    }
  }

  openDataset(req: OpenDatasetRequest): Promise<DatasetSnapshot> {
    return this.serial(() => this.openDatasetNow(req))
  }

  private async openDatasetNow(req: OpenDatasetRequest): Promise<DatasetSnapshot> {
    const maloiPath = req.maloiPath ?? null
    const configPath = req.configPath ?? null
    this.approved(req.root, 'The dataset folder')
    await checkRoot(req.root)
    if (maloiPath) {
      this.approved(maloiPath, 'The .maloi file')
      await checkFileWithExtension(maloiPath, '.maloi', 'The .maloi file')
    }
    if (configPath) {
      this.approved(configPath, 'The .config file')
      await checkFileWithExtension(configPath, '.config', 'The .config file')
    }
    const dbPath = join(req.root, DB_FILE)
    const db = ResultsDb.open(dbPath)
    try {
      return await this.load(req.root, dbPath, db, maloiPath, configPath, req.runId ?? null)
    } finally {
      db.close()
    }
  }

  private async load(
    root: string,
    dbPath: string,
    db: ResultsDb,
    maloiPath: string | null,
    configPath: string | null,
    wantedRun: number | null
  ): Promise<DatasetSnapshot> {
    const runs = db.runs()
    if (runs.length === 0) throw new Error('compare_results.db has no runs.')
    const run = runs.find((r) => r.id === wantedRun) ?? runs[runs.length - 1]
    const rawPreds = db.predictions(run.id)
    const detectedAt = runTime(run.created)
    const edits = activeEdits(await readJournal(root), detectedAt)
    const version = this.lastVersion + 1
    const { records, warnings } = await buildRecords(root, db.imageNames(run.id), rawPreds, edits, version)
    const classSet = await buildClassSet(db.classNames(run.id), maloiPath, configPath, warnings)
    this.lastVersion = version
    this.open = {
      root,
      runId: run.id,
      classCount: classSet.classes.length,
      detectedAt,
      rawPreds,
      records: new Map(records.map((r) => [r.name, r]))
    }
    return { root, dbPath, runs, runId: run.id, iouThr: run.iouThr, classSet, images: records, warnings }
  }

  moveImage(req: MoveRequest): Promise<ImageRecord> {
    return this.serial(() => this.moveImageNow(req))
  }

  private async moveImageNow(req: MoveRequest): Promise<ImageRecord> {
    const { root } = this.require()
    const record = this.record(req.name)
    if (record.split === req.to) return record
    if (record.imagePath === null) throw new Error(`Image "${req.name}" was not found on disk.`)
    const files = await moveImageFiles(root, req.name, record.split, req.to, record.labelPath !== null)
    const entry = newEntry({ kind: 'move', name: req.name, from: record.split, to: req.to, files })
    try {
      await appendJournal(root, entry)
    } catch (error) {
      const back = await moveImageFiles(root, req.name, req.to, record.split, record.labelPath !== null).then(
        () => null,
        (e: unknown) => String(e)
      )
      const outcome = back === null ? 'the move was reverted' : `REVERT FAILED (${back}); the files are now at ${files.map((f) => f.to).join(', ')}`
      throw new Error(`Could not write the journal, ${outcome}: ${String(error)}`)
    }
    return this.store(await relocate(root, record, req.to))
  }

  saveLabel(req: SaveLabelRequest): Promise<ImageRecord> {
    return this.serial(() => this.saveLabelNow(req))
  }

  private async saveLabelNow(req: SaveLabelRequest): Promise<ImageRecord> {
    const { root, classCount } = this.require()
    const record = this.record(req.name)
    if (record.imagePath === null) throw new Error(`Image "${req.name}" was not found on disk.`)
    const bad = req.gt.find((b) => !Number.isInteger(b.classId) || b.classId < 0 || b.classId >= classCount)
    if (bad) {
      throw new Error(`Class id ${bad.classId} is outside 0..${classCount - 1}; load a .maloi to use class ${bad.classId}.`)
    }
    const path = labelPathFor(root, record.split, req.name)
    const before = await readTextIfExists(path)
    const after = formatYoloLabel(req.gt)
    if (before === after) return record
    await writeLabelText(path, after)
    try {
      await appendJournal(root, newEntry({ kind: 'label', name: req.name, labelPath: path, before, after }))
    } catch (error) {
      await restoreLabel(path, before)
      throw new Error(`Could not write the journal, the label edit was reverted: ${String(error)}`)
    }
    return this.store({ ...record, labelPath: path, gt: parseYoloLabel(after).boxes, version: record.version + 1 })
  }

  editImage(req: EditImageRequest): Promise<ImageRecord> {
    return this.serial(() => this.editImageNow(req))
  }

  private async editImageNow(req: EditImageRequest): Promise<ImageRecord> {
    const { root } = this.require()
    const record = this.record(req.name)
    if (record.imagePath === null) throw new Error(`Image "${req.name}" was not found on disk.`)
    if (isNeutralEdit(req.edit)) throw new Error('Nothing to apply: the edit is neutral.')
    const applied = await applyImageEdit(root, record.split, req.name, req.edit)
    try {
      await appendJournal(root, applied.entry)
    } catch (error) {
      const back = await applied.rollback().then(
        () => 'the edit was reverted',
        (e: unknown) => `REVERT FAILED (${String(e)}); the original is at ${applied.entry.backupPath}`
      )
      throw new Error(`Could not write the journal, ${back}: ${String(error)}`)
    }
    return this.store(await this.refit(root, await relocate(root, record, record.split)))
  }

  /** Re-fits the predictions of `record` (normalized to the original image) over its active edits. */
  private async refit(root: string, record: ImageRecord): Promise<ImageRecord> {
    const steps = activeEdits(await readJournal(root), this.require().detectedAt).get(record.name)
    return { ...record, preds: fitPreds(this.require().rawPreds.get(record.name) ?? [], steps) }
  }

  undo(): Promise<UndoResult> {
    return this.serial(() => this.undoNow())
  }

  private async undoNow(): Promise<UndoResult> {
    const { root, detectedAt } = this.require()
    const entries = await readJournal(root)
    const entry = latestUndoable(entries)
    if (!entry) return { undone: null, record: null }
    if (entry.kind === 'edit' && Date.parse(entry.at) <= detectedAt) {
      throw new Error(
        `Cannot undo the image edit of "${entry.name}": this database run was made after it, so its predictions belong to the edited image. The original is in tmp/bkp.`
      )
    }
    const record = this.record(entry.name)
    const reverted = await this.revert(root, entry, record).catch((error: unknown) => {
      const what =
        entry.kind === 'move'
          ? `move of "${entry.name}" to ${entry.to}`
          : entry.kind === 'edit'
            ? `image edit of "${entry.name}"`
            : `label edit of "${entry.name}"`
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`Cannot undo the latest change (${what}): ${reason}`)
    })
    try {
      await appendJournal(root, newEntry({ kind: 'undo', name: entry.name, undoes: entry.id }))
    } catch (error) {
      await (reverted.redo ?? (() => this.reapply(root, entry, record)))().catch(() => undefined)
      throw new Error(`Could not write the journal, the undo was reverted: ${String(error)}`)
    }
    const fresh = await relocate(root, record, reverted.split)
    return { undone: entry, record: this.store(entry.kind === 'edit' ? await this.refit(root, fresh) : fresh) }
  }

  /** Puts the disk back to the state before a revert (used when the 'undo' journal append fails). */
  private async reapply(root: string, entry: JournalEntry, record: ImageRecord): Promise<void> {
    if (entry.kind === 'move' && entry.from && entry.to) {
      await moveImageFiles(root, entry.name, entry.from, entry.to, (entry.files?.length ?? 0) >= 2)
    } else if (entry.kind === 'label' && entry.after !== undefined) {
      await writeLabelText(labelPathFor(root, record.split, entry.name), entry.after)
    }
  }

  private async revert(
    root: string,
    entry: JournalEntry,
    record: ImageRecord
  ): Promise<{ split: Split; redo?: () => Promise<void> }> {
    if (entry.kind === 'move') {
      if (record.split !== entry.to) throw new Error(`Cannot undo: "${entry.name}" is no longer in ${entry.to}.`)
      return { split: await undoMove(root, entry) }
    }
    if (entry.kind === 'edit') return { split: record.split, ...(await undoEdit(root, entry, record.split)) }
    await undoLabel(root, entry, record.split)
    return { split: record.split }
  }

  async journal(): Promise<JournalEntry[]> {
    return readJournal(this.require().root)
  }
}

/** `runs.created` (SQLite UTC text, "YYYY-MM-DD HH:MM:SS[.sss]") in ms; 0 when it cannot be read. */
function runTime(created: string): number {
  const ms = Date.parse(`${created.trim().replace(' ', 'T')}Z`)
  return Number.isNaN(ms) ? 0 : ms
}

async function restoreLabel(path: string, before: string | null): Promise<void> {
  if (before === null) await unlink(path).catch(() => undefined)
  else await writeLabelText(path, before).catch(() => undefined)
}
