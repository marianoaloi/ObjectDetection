/**
 * YOLO label text <-> boxes (pure). Format: one box per line, "classId x y w h", normalized centre
 * form. Reading follows compare_labels.py: split on whitespace, lines with fewer than 5 fields are
 * skipped, classId = int(float(field 0)).
 */
import type { GtBox, XYWH } from '../domain'

export interface ParsedLabel {
  boxes: GtBox[]
  /** Non-empty lines that could not be read (fewer than 5 fields, or not numbers). */
  skipped: number
}

/** Parses a label file's text. Box ids default to "gt-<index>". */
export function parseYoloLabel(text: string, makeId: (index: number) => string = (i) => `gt-${i}`): ParsedLabel {
  const boxes: GtBox[] = []
  let skipped = 0
  for (const line of text.split(/\r\n|\r|\n/)) {
    const fields = line.trim().split(/\s+/)
    if (fields.length === 1 && fields[0] === '') continue
    const nums = fields.length >= 5 ? fields.slice(0, 5).map(Number) : []
    if (nums.length === 0 || nums.some((n) => !Number.isFinite(n))) {
      skipped++
      continue
    }
    boxes.push({ id: makeId(boxes.length), classId: Math.trunc(nums[0]), x: nums[1], y: nums[2], w: nums[3], h: nums[4] })
  }
  return { boxes, skipped }
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
}

/**
 * Formats boxes as label text: "classId x y w h" with 6 decimals, coordinates clamped to 0..1,
 * one line per box, trailing newline; '' for no boxes.
 */
export function formatYoloLabel(boxes: ReadonlyArray<XYWH & { classId: number }>): string {
  return boxes
    .map((b) => `${Math.trunc(b.classId)} ${[b.x, b.y, b.w, b.h].map((n) => clamp01(n).toFixed(6)).join(' ')}\n`)
    .join('')
}
