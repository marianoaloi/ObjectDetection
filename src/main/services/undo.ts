/**
 * Reverts a journal entry. Journal entries are UNTRUSTED input: every path is re-derived from the
 * root, SPLIT_DIRS and the validated image name; the absolute paths stored in the entry are never
 * used for file operations. Nothing is clobbered: a refusal leaves the disk untouched.
 */
import { unlink } from 'node:fs/promises'
import { SPLITS, type JournalEntry, type Split } from '../../shared/domain'
import { readTextIfExists } from './fsutil'
import { labelPathFor, writeLabelText } from './labels'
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
