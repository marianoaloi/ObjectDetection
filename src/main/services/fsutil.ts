/**
 * Small, careful filesystem helpers. Nothing here overwrites a file unless it is the documented
 * atomic replace of atomicWriteFile.
 */
import { constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink
} from 'node:fs/promises'
import { dirname, join } from 'node:path'

export async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (isErrno(error, 'ENOENT') || isErrno(error, 'ENOTDIR')) return false
    throw error
  }
}

export async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

export function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code
}

/** Reads a UTF-8 file, or null when it does not exist. */
export async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return null
    throw error
  }
}

/** Writes `text` (UTF-8) or raw bytes next to `path` and renames it over `path`, fsyncing first. mkdir -p the folder. */
export async function atomicWriteFile(path: string, text: string | Buffer): Promise<void> {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, `.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`)
  const handle = await open(temp, 'w')
  try {
    if (typeof text === 'string') await handle.writeFile(text, 'utf8')
    else await handle.writeFile(text)
    await handle.sync()
  } catch (error) {
    await handle.close()
    await unlink(temp).catch(() => undefined)
    throw error
  }
  await handle.close()
  try {
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

/**
 * Moves a file without ever overwriting: throws when `to` exists. Falls back to copy, size check
 * and unlink when the move crosses devices (EXDEV).
 */
export async function moveFileNoOverwrite(from: string, to: string): Promise<void> {
  if (await pathExists(to)) throw new Error(`Destination already exists: ${to}`)
  await mkdir(dirname(to), { recursive: true })
  try {
    // link() never replaces an existing file (rename() does on Windows).
    await link(from, to)
  } catch (error) {
    if (isErrno(error, 'EEXIST')) throw new Error(`Destination already exists: ${to}`)
    if (!LINK_UNSUPPORTED.some((code) => isErrno(error, code))) throw error
    await copyVerifyUnlink(from, to)
    return
  }
  try {
    await unlink(from)
  } catch (error) {
    await unlink(to).catch(() => undefined)
    throw error
  }
}

const LINK_UNSUPPORTED = ['EXDEV', 'EPERM', 'ENOTSUP', 'EINVAL', 'EISDIR', 'ENOSYS']

async function copyVerifyUnlink(from: string, to: string): Promise<void> {
  try {
    await copyFile(from, to, constants.COPYFILE_EXCL)
  } catch (error) {
    // Never delete a file we did not create; a partial copy of ours must not block later moves.
    if (!isErrno(error, 'EEXIST')) await unlink(to).catch(() => undefined)
    throw error
  }
  const synced = await open(to, 'r+')
  try {
    await synced.sync()
  } finally {
    await synced.close()
  }
  const [source, copy] = await Promise.all([stat(from), stat(to)])
  if (source.size !== copy.size) {
    await unlink(to).catch(() => undefined)
    throw new Error(`Copy verification failed (size mismatch) for ${from}`)
  }
  await unlink(from)
}
