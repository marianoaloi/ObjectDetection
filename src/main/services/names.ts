/** Validation of image names that come from the renderer (they are DB keys, never paths). */
import { parse } from 'node:path'
import { z } from 'zod'

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** True for a plain file name: no separators, no '..', no NUL, no ':' (drive letters / ADS). */
export function isSafeImageName(name: string): boolean {
  if (name.length === 0 || name.length > 255) return false
  if (/[\\/\0:]/.test(name)) return false
  if (name === '.' || name === '..' || name.includes('..')) return false
  if (name.endsWith('.') || name !== name.trim()) return false
  return !RESERVED.test(name)
}

export const imageNameSchema = z.string().refine(isSafeImageName, {
  message: 'must be a plain image file name (no path separators, "..", ":" or NUL)'
})

/** "00001 (1).jpg" -> "00001 (1)" */
export function labelStem(imageName: string): string {
  return parse(imageName).name
}
