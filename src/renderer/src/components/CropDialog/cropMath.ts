/**
 * Crop geometry of the CropDialog (ported from VideoEditor). Pure functions, no DOM.
 *
 * The preview has the size of the SOURCE image at every rotation, because that is how the edit is
 * saved: the picture turns inside its own canvas, black where nothing is left. A crop is only drawn
 * unrotated, so selection pixels are source pixels, the space of `ImageEdit.crop`.
 */
import { clampRect, type Rect, type Size } from './geometry'

/** A rectangle with fractional coordinates (view or image pixels). */
export interface FloatRect {
  x: number
  y: number
  w: number
  h: number
}

export interface Point {
  x: number
  y: number
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br'

/** Corner grab distance (Manhattan distance in view pixels). */
export const CORNER_GRAB_PX = 20
/** Minimum selection edge in view pixels. */
export const MIN_SELECTION_VIEW_PX = 30
/** Minimum selection edge in source pixels. */
export const MIN_SELECTION_SOURCE_PX = 2

const EPSILON = 1e-9

/** Scale that fits `image` inside `box` keeping the aspect ratio (1 for degenerate input). */
export function fitScale(image: Size, box: Size): number {
  if (image.width <= 0 || image.height <= 0 || box.width <= 0 || box.height <= 0) return 1
  return Math.min(box.width / image.width, box.height / image.height)
}

/** `trunc(view / scale)` for each value on its own, clamped into `bounds`. */
export function viewToImageRect(view: FloatRect, scale: number, bounds: Size): Rect {
  const t = (v: number): number => Math.trunc(v / scale + EPSILON)
  return clampRect({ x: t(view.x), y: t(view.y), w: t(view.w), h: t(view.h) }, bounds)
}

export function cornerPoint(rect: FloatRect, corner: Corner): Point {
  return {
    x: corner === 'tl' || corner === 'bl' ? rect.x : rect.x + rect.w,
    y: corner === 'tl' || corner === 'tr' ? rect.y : rect.y + rect.h
  }
}

export function oppositeCorner(corner: Corner): Corner {
  const map: Record<Corner, Corner> = { tl: 'br', tr: 'bl', bl: 'tr', br: 'tl' }
  return map[corner]
}

/** The corner within `radius` (Manhattan) of `point`, nearest first, or `null`. */
export function hitCorner(rect: FloatRect, point: Point, radius = CORNER_GRAB_PX): Corner | null {
  let best: Corner | null = null
  let bestDistance = radius
  for (const corner of ['tl', 'tr', 'bl', 'br'] as const) {
    const c = cornerPoint(rect, corner)
    const distance = Math.abs(point.x - c.x) + Math.abs(point.y - c.y)
    if (distance < bestDistance) {
      best = corner
      bestDistance = distance
    }
  }
  return best
}

export function containsPoint(rect: FloatRect, point: Point): boolean {
  return (
    point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h
  )
}

function clampNumber(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi))
}

/**
 * Rectangle from a fixed `anchor` to the dragged `point`: clamped to `bounds`, flips over the
 * anchor, and never smaller than `min` on either edge (it grows away from the anchor in the
 * direction of the pointer, shifted back inside the bounds when needed).
 */
export function rectFromAnchor(anchor: Point, point: Point, bounds: Size, min: number): FloatRect {
  const px = clampNumber(point.x, 0, bounds.width)
  const py = clampNumber(point.y, 0, bounds.height)
  const edge = (a: number, p: number, limit: number): [number, number] => {
    const dir = p >= a ? 1 : -1
    const length = Math.max(Math.abs(p - a), Math.min(min, limit))
    const far = a + dir * length
    if (far > limit) return [limit - length, length]
    if (far < 0) return [0, length]
    return [dir > 0 ? a : far, length]
  }
  const [x, w] = edge(anchor.x, px, bounds.width)
  const [y, h] = edge(anchor.y, py, bounds.height)
  return { x, y, w, h }
}

/** Moves a rectangle by (dx, dy) keeping it inside `bounds`. */
export function moveRect(rect: FloatRect, dx: number, dy: number, bounds: Size): FloatRect {
  return {
    x: clampNumber(rect.x + dx, 0, bounds.width - rect.w),
    y: clampNumber(rect.y + dy, 0, bounds.height - rect.h),
    w: rect.w,
    h: rect.h
  }
}
