/** Geometry types and the neutral check of the crop dialog (ported from VideoEditor, no zod). */
import type { ImageEdit } from '@shared/domain'

/** A rectangle in integer pixels. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Size {
  width: number
  height: number
}

/** True when applying the edit would change nothing. */
export function isNeutralEdit(edit: ImageEdit): boolean {
  return (
    edit.crop === null &&
    (edit.bright === null || edit.bright === 0) &&
    (edit.contrast === null || edit.contrast === 1) &&
    (edit.transpose === null || edit.transpose === 0) &&
    (edit.paint ?? []).length === 0
  )
}

/** Clamps a rectangle into `bounds`, keeping at least 1x1. */
export function clampRect(rect: Rect, bounds: Size): Rect {
  const x = Math.min(Math.max(0, Math.trunc(rect.x)), Math.max(0, bounds.width - 1))
  const y = Math.min(Math.max(0, Math.trunc(rect.y)), Math.max(0, bounds.height - 1))
  const w = Math.max(1, Math.min(Math.trunc(rect.w), bounds.width - x))
  const h = Math.max(1, Math.min(Math.trunc(rect.h), bounds.height - y))
  return { x, y, w, h }
}
