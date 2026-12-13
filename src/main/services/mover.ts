/**
 * Moves an image and its label between splits. Paths are derived from root + split + the validated
 * image name, never taken from callers. Never overwrites; rolls back the image if the label fails.
 */
import type { Split } from '../../shared/domain'
import { isFile, moveFileNoOverwrite, pathExists } from './fsutil'
import { imagePathFor, labelPathFor } from './labels'
import { isSafeImageName } from './names'

export interface MovedFile {
  from: string
  to: string
}

export async function moveImageFiles(
  root: string,
  name: string,
  from: Split,
  to: Split,
  withLabel: boolean
): Promise<MovedFile[]> {
  if (!isSafeImageName(name)) throw new Error(`Invalid image name "${name}"`)
  if (from === to) return []
  const pairs: MovedFile[] = [{ from: imagePathFor(root, from, name), to: imagePathFor(root, to, name) }]
  if (withLabel) pairs.push({ from: labelPathFor(root, from, name), to: labelPathFor(root, to, name) })
  await checkPairs(pairs)
  if (!withLabel) await refuseStaleLabel(labelPathFor(root, to, name))
  return movePairs(pairs)
}

/** An image without a label must not adopt a stale label already sitting in the destination. */
async function refuseStaleLabel(path: string): Promise<void> {
  if (await pathExists(path)) throw new Error(`Cannot move: destination already exists (${path}). Nothing was changed.`)
}

async function checkPairs(pairs: readonly MovedFile[]): Promise<void> {
  for (const pair of pairs) {
    if (!(await isFile(pair.from))) throw new Error(`Source file not found: ${pair.from}`)
    if (await pathExists(pair.to)) {
      throw new Error(`Cannot move: destination already exists (${pair.to}). Nothing was changed.`)
    }
  }
}

async function movePairs(pairs: readonly MovedFile[]): Promise<MovedFile[]> {
  const done: MovedFile[] = []
  try {
    for (const pair of pairs) {
      await moveFileNoOverwrite(pair.from, pair.to)
      done.push(pair)
    }
  } catch (error) {
    await rollback(done)
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Move failed, files were restored: ${reason}`)
  }
  return done
}

async function rollback(done: readonly MovedFile[]): Promise<void> {
  for (const pair of [...done].reverse()) {
    await moveFileNoOverwrite(pair.to, pair.from).catch(() => undefined)
  }
}
