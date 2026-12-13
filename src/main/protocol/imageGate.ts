/**
 * Path gate of the odimg: scheme (pure, lexical). Only image files directly inside
 * <root>/images or <root>/tmp/{train,R,test}/images may be served: never the DB, the journal or labels.
 */
import { extname, isAbsolute, relative, sep } from 'node:path'
import { IMAGE_EXTENSIONS, SPLITS, SPLIT_DIRS } from '../../shared/domain'

export type GateResult = { ok: true; path: string } | { ok: false; status: 400 | 403 }

const ALLOWED_DIRS: readonly string[] = SPLITS.map((s) => (SPLIT_DIRS[s] === '.' ? 'images' : `${SPLIT_DIRS[s]}/images`))

/** UNC, device ("\\?\", "\\.\"), NUL, or anything that is not a plain drive/absolute path. */
export function hasSafePathSyntax(path: string): boolean {
  if (path.includes('\0')) return false
  if (path.startsWith('\\\\') || path.startsWith('//')) return false
  if (!isAbsolute(path)) return false
  // Only the drive colon (index 1) is allowed: any other ':' is an NTFS alternate data stream.
  if (path.indexOf(':', 2) !== -1) return false
  return !/^[a-zA-Z]:/.test(path) || /^[a-zA-Z]:[\\/]/.test(path)
}

export function gateImagePath(requested: string | null, root: string): GateResult {
  if (requested === null || !hasSafePathSyntax(requested) || !hasSafePathSyntax(root)) return { ok: false, status: 400 }
  if (!IMAGE_EXTENSIONS.includes(extname(requested).toLowerCase())) return { ok: false, status: 403 }
  const rel = relative(root, requested)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return { ok: false, status: 403 }
  const parts = rel.split(sep)
  const dir = parts.slice(0, -1).join('/')
  return ALLOWED_DIRS.includes(dir) ? { ok: true, path: requested } : { ok: false, status: 403 }
}
