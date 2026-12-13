import { join } from 'node:path'
import { SPLIT_DIRS, type Split } from '../../shared/domain'
import { atomicWriteFile, readTextIfExists } from './fsutil'
import { labelStem } from './names'

/** Where the label of `name` lives (or would live) in `split`. Derived, never taken from input. */
export function labelPathFor(root: string, split: Split, name: string): string {
  return join(root, SPLIT_DIRS[split], 'labels', `${labelStem(name)}.txt`)
}

export function imagePathFor(root: string, split: Split, name: string): string {
  return join(root, SPLIT_DIRS[split], 'images', name)
}

export const readLabelText = readTextIfExists

/** Atomic write (temp file in the same dir + fsync + rename); creates the labels folder. */
export async function writeLabelText(path: string, text: string): Promise<void> {
  await atomicWriteFile(path, text)
}
