/**
 * Reverts a journal entry. Journal entries are UNTRUSTED input: every path is re-derived from the
 * root, SPLIT_DIRS and the validated image name; the absolute paths stored in the entry are never
 * used for file operations. Nothing is clobbered: a refusal leaves the disk untouched.
 */
import { readFile, unlink } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { SPLITS, type JournalEntry, type Split } from '../../shared/domain'
import { atomicWriteFile, readTextIfExists } from './fsutil'
import { BACKUP_RELATIVE, sha256Hex } from './imageEdit'
import { imagePathFor, labelPathFor, writeLabelText } from './labels'
import { moveImageFiles } from './mover'
import { isSafeImageName } from './names'

function requireSplit(value: Split | undefined, what: string): Split {
  if (value === undefined || !SPLITS.includes(value)) throw new Error(`Journal entry is corrupt (${what}); cannot undo.`)
  return value
}

/** Undoes a 'move' entry. Returns the split the image is back in. */
export async function undoMove(root: string, entry: JournalEntry): Promise<Split> {
  if (!isSafeImageName(entry.name)) throw new Error('Journal entry is corrupt (image name); cannot undo.')
  const from = requireSplit(entry.from, 'from')
  const to = requireSplit(entry.to, 'to')
  const withLabel = (entry.files?.length ?? 0) >= 2
  await moveImageFiles(root, entry.name, to, from, withLabel)
  return from
}

/** The backup file of an 'edit' entry, accepted only when it is a plain file name inside <root>/tmp/bkp. */
function trustedBackupPath(root: string, entry: JournalEntry): string {
  const dir = resolve(root, BACKUP_RELATIVE)
  const given = entry.backupPath
  const file = given === undefined ? '' : resolve(given)
  const ok = given !== undefined && dirname(file) === dir && isSafeImageName(basename(file))
  if (!ok) throw new Error('Journal entry is corrupt (backup path); cannot undo.')
  return file
}

export interface UndoneEdit {
  /** Puts the edited image and label back (used when the 'undo' journal append fails). */
  redo: () => Promise<void>
}

/**
 * Undoes an 'edit' entry in the image's current split. Refuses (touching nothing) unless the image
 * is still byte-identical to what the edit wrote and the label text still equals the edit's `after`.
 * The backup file is kept.
 */
export async function undoEdit(root: string, entry: JournalEntry, currentSplit: Split): Promise<UndoneEdit> {
  if (!isSafeImageName(entry.name)) throw new Error('Journal entry is corrupt (image name); cannot undo.')
  if (entry.writtenSha === undefined) throw new Error('Journal entry is corrupt (checksum); cannot undo.')
  const backup = trustedBackupPath(root, entry)
  const imagePath = imagePathFor(root, currentSplit, entry.name)
  const labelPath = labelPathFor(root, currentSplit, entry.name)
  const [edited, labelNow, original] = await Promise.all([
    readFile(imagePath).catch(() => null),
    readTextIfExists(labelPath),
    readFile(backup).catch(() => null)
  ])
  if (edited === null || sha256Hex(edited) !== entry.writtenSha) {
    throw new Error(`the image "${entry.name}" was changed since the edit (or moved).`)
  }
  if (labelNow !== (entry.after ?? null)) throw new Error(`the label of "${entry.name}" was changed since the edit.`)
  if (original === null) throw new Error('the backup of the original image is missing.')
  await atomicWriteFile(imagePath, original)
  const redo = async (): Promise<void> => {
    await atomicWriteFile(imagePath, edited)
    if (labelNow !== null) await writeLabelText(labelPath, labelNow)
  }
  try {
    if (entry.before === null) await unlink(labelPath).catch(() => undefined)
    else if (entry.before !== undefined) await writeLabelText(labelPath, entry.before)
  } catch (error) {
    await redo().catch(() => undefined)
    throw error
  }
  return { redo }
}

/** Undoes a 'label' entry in the image's current split; refuses when the file changed since. */
export async function undoLabel(root: string, entry: JournalEntry, currentSplit: Split): Promise<void> {
  if (!isSafeImageName(entry.name)) throw new Error('Journal entry is corrupt (image name); cannot undo.')
  if (entry.after === undefined || entry.before === undefined) {
    throw new Error('Journal entry is corrupt (label text); cannot undo.')
  }
  const path = labelPathFor(root, currentSplit, entry.name)
  const current = await readTextIfExists(path)
  if (current !== entry.after) {
    throw new Error(`Cannot undo the label edit of "${entry.name}": the label file was changed since (or moved).`)
  }
  if (entry.before === null) await unlink(path)
  else await writeLabelText(path, entry.before)
}
