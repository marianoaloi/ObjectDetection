/**
 * Pure maths of an in-place image edit (no node imports): when is an edit a no-op, how big is the
 * result, and where do normalized YOLO boxes (centre x, centre y, w, h in 0..1) land afterwards.
 *
 * Legacy rule (VideoEditor imageOps.applyEdit): WITH a crop only the crop is applied (boxes are
 * clipped to it and renormalized); WITHOUT one, brightness/contrast leave boxes alone and the
 * rotation is `clockwise = -(transpose ?? 0)` degrees about the image centre INSIDE THE SAME canvas.
 * Screen convention: y grows downward, so a positive clockwise angle moves (1,0) towards (0,1) -
 * the same as sharp's rotate(+deg).
 */
import type { ImageEdit, XYWH } from '../domain'

export interface Size {
  width: number
  height: number
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A rotation under 1 px of box size is not worth keeping. */
const MIN_PIXELS = 1

export function isNeutralEdit(edit: ImageEdit): boolean {
  return (
    edit.crop === null &&
    (edit.bright ?? 0) === 0 &&
    (edit.contrast ?? 1) === 1 &&
    (edit.transpose ?? 0) === 0 &&
    (edit.paint ?? []).length === 0
  )
}

/** The crop intersected with the image (VideoEditor validateCrop), or null when it is outside. */
export function clampCrop(crop: Rect, size: Size): Rect | null {
  if (crop.x >= size.width || crop.y >= size.height || crop.w < 1 || crop.h < 1) return null
  return { x: crop.x, y: crop.y, w: Math.min(crop.w, size.width - crop.x), h: Math.min(crop.h, size.height - crop.y) }
}

/** Clockwise degrees (on screen) the edit rotates by; 0 when a crop is present (crop wins). */
function clockwiseDegrees(edit: ImageEdit): number {
  if (edit.crop !== null) return 0
  const deg = -(edit.transpose ?? 0)
  return deg % 360 === 0 ? 0 : deg
}

/** Size after the edit: the crop's size; otherwise unchanged (rotation keeps the canvas). */
export function editedSize(size: Size, edit: ImageEdit): Size {
  const rect = edit.crop === null ? null : clampCrop(edit.crop, size)
  return rect === null ? { ...size } : { width: rect.w, height: rect.h }
}

function clipToCrop<T extends XYWH>(box: T, size: Size, crop: Rect): T | null {
  const x1 = Math.max((box.x - box.w / 2) * size.width, crop.x)
  const y1 = Math.max((box.y - box.h / 2) * size.height, crop.y)
  const x2 = Math.min((box.x + box.w / 2) * size.width, crop.x + crop.w)
  const y2 = Math.min((box.y + box.h / 2) * size.height, crop.y + crop.h)
  // A box that only grazes the crop (under one pixel wide or high) is dropped, not kept as a sliver.
  if (x2 - x1 < 1 || y2 - y1 < 1) return null
  return {
    ...box,
    x: ((x1 + x2) / 2 - crop.x) / crop.w,
    y: ((y1 + y2) / 2 - crop.y) / crop.h,
    w: (x2 - x1) / crop.w,
    h: (y2 - y1) / crop.h
  }
}

function rotateBox<T extends XYWH>(box: T, size: Size, clockwiseDeg: number): T | null {
  const rad = (clockwiseDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const cx = size.width / 2
  const cy = size.height / 2
  const hw = (box.w * size.width) / 2
  const hh = (box.h * size.height) / 2
  const bx = box.x * size.width - cx
  const by = box.y * size.height - cy
  const xs: number[] = []
  const ys: number[] = []
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const dx = bx + sx * hw
    const dy = by + sy * hh
    xs.push(cx + dx * cos - dy * sin)
    ys.push(cy + dx * sin + dy * cos)
  }
  const x1 = Math.max(Math.min(...xs), 0)
  const y1 = Math.max(Math.min(...ys), 0)
  const x2 = Math.min(Math.max(...xs), size.width)
  const y2 = Math.min(Math.max(...ys), size.height)
  if (x2 - x1 < MIN_PIXELS || y2 - y1 < MIN_PIXELS) return null
  return {
    ...box,
    x: (x1 + x2) / 2 / size.width,
    y: (y1 + y2) / 2 / size.height,
    w: (x2 - x1) / size.width,
    h: (y2 - y1) / size.height
  }
}

/** Re-fits boxes (normalized to an image of `size`) to the edited image; other fields are kept. */
export function editBoxes<T extends XYWH>(boxes: readonly T[], size: Size, edit: ImageEdit): T[] {
  if (edit.crop !== null) {
    const rect = clampCrop(edit.crop, size)
    if (rect === null) return []
    return boxes.flatMap((b) => clipToCrop(b, size, rect) ?? [])
  }
  const deg = clockwiseDegrees(edit)
  if (deg === 0) return boxes.map((b) => ({ ...b }))
  return boxes.flatMap((b) => rotateBox(b, size, deg) ?? [])
}

/** Folds edits in order; each edit is described against the size the image had BEFORE it. */
export function applyEdits<T extends XYWH>(
  boxes: readonly T[],
  edits: ReadonlyArray<{ edit: ImageEdit; size: Size }>
): T[] {
  return edits.reduce<T[]>((acc, e) => editBoxes(acc, e.size, e.edit), boxes.map((b) => ({ ...b })))
}
