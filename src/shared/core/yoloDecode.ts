/**
 * Pure post-processing of a YOLO ONNX model's raw output, with the rules of Ultralytics' predict()
 * (what compare_labels.py calls): best class per anchor, class-aware NMS at IoU 0.7, at most 300
 * boxes, boxes clipped to the image. Layouts, told apart by outputLayout():
 *   - yolov5:     [1, anchors, 5 + classes]: cx, cy, w, h, objectness, ...class scores
 *   - anchorFree: [1, 4 + classes, anchors]: one COLUMN per anchor, no objectness
 *   - end2end:    [1, maxDet, 6]: x1, y1, x2, y2, score, classId; already suppressed
 * All give pixels of the letterboxed model input.
 */
import type { XYWH } from '../domain'

/** Ultralytics predict() defaults. */
export const NMS_IOU = 0.7
export const MAX_DETECTIONS = 300

export interface InputSize {
  width: number
  height: number
}

/** How an image was fitted into the model input: scaled by `scale`, then shifted by the padding. */
export interface Letterbox {
  scale: number
  padX: number
  padY: number
  resizedWidth: number
  resizedHeight: number
  source: InputSize
}

/** A detection: normalized centre-form box, class id and confidence. */
export interface Detection extends XYWH {
  classId: number
  conf: number
}

export type OutputLayout = 'yolov5' | 'anchorFree' | 'end2end'

/** Ultralytics' LetterBox geometry: centred, the odd padding pixel goes right / bottom. */
export function letterboxFor(source: InputSize, input: InputSize): Letterbox {
  const scale = Math.min(input.width / source.width, input.height / source.height)
  const resizedWidth = Math.max(1, Math.round(source.width * scale))
  const resizedHeight = Math.max(1, Math.round(source.height * scale))
  return {
    scale,
    padX: Math.max(0, Math.round((input.width - resizedWidth) / 2 - 0.1)),
    padY: Math.max(0, Math.round((input.height - resizedHeight) / 2 - 0.1)),
    resizedWidth,
    resizedHeight,
    source
  }
}

/** Anchor points of a stride 8/16/32 head: 8400 at 640 x 640. */
function gridCells(input: InputSize): number {
  return [8, 16, 32].reduce((n, s) => n + Math.ceil(input.width / s) * Math.ceil(input.height / s), 0)
}

export function outputLayout(dims: readonly number[], input: InputSize): OutputLayout {
  const shape = `[${dims.join(', ')}]`
  if (dims.length !== 3 || dims[0] !== 1) throw new Error(`This is not a YOLO detection model: output shape ${shape}.`)
  const [, rows, cols] = dims
  const cells = gridCells(input)
  // The anchor count goes first: it tells a 1-class YOLOv5 ([1, 25200, 6]) from an end2end export ([1, 300, 6]).
  const layout: OutputLayout =
    cols === cells ? 'anchorFree' : rows === 3 * cells ? 'yolov5' : cols === 6 ? 'end2end' : rows < cols ? 'anchorFree' : 'yolov5'
  if ((layout === 'anchorFree' && rows < 5) || (layout === 'yolov5' && cols < 6)) {
    throw new Error(`This is not a YOLO detection model: output shape ${shape} has no class scores.`)
  }
  return layout
}

/** Classes the model was trained with, or null when its output does not tell (end2end). */
export function modelClassCount(dims: readonly number[], input: InputSize): number | null {
  const layout = outputLayout(dims, input)
  return layout === 'end2end' ? null : layout === 'yolov5' ? dims[2] - 5 : dims[1] - 4
}

/** A candidate in input pixels, corner form. */
interface Candidate {
  x1: number
  y1: number
  x2: number
  y2: number
  classId: number
  conf: number
}

/** Anchors of the two raw layouts: `at(a, r)` reads value r of anchor a. */
function rawCandidates(
  anchors: number,
  classes: number,
  firstClass: number,
  at: (anchor: number, row: number) => number,
  conf: number
): Candidate[] {
  const out: Candidate[] = []
  for (let a = 0; a < anchors; a++) {
    const objectness = firstClass === 5 ? at(a, 4) : 1
    if (!(objectness > conf)) continue
    let classId = 0
    let best = 0
    for (let c = 0; c < classes; c++) {
      const score = at(a, firstClass + c)
      if (score > best) {
        best = score
        classId = c
      }
    }
    if (!(best * objectness > conf)) continue
    const [cx, cy, w, h] = [at(a, 0), at(a, 1), at(a, 2), at(a, 3)]
    out.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, classId, conf: best * objectness })
  }
  return out
}

function cornerIou(a: Candidate, b: Candidate): number {
  const iw = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1))
  const ih = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
  const inter = iw * ih
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter
  return union > 0 ? inter / union : 0
}

/** Greedy, class-aware: boxes of different classes never suppress each other. Confidence descending. */
function suppress(candidates: readonly Candidate[]): Candidate[] {
  const kept: Candidate[] = []
  for (const c of [...candidates].sort((a, b) => b.conf - a.conf)) {
    if (kept.length >= MAX_DETECTIONS) break
    if (!kept.some((k) => k.classId === c.classId && cornerIou(k, c) > NMS_IOU)) kept.push(c)
  }
  return kept
}

function toDetection(c: Candidate, lb: Letterbox): Detection {
  const { width, height } = lb.source
  const clip = (v: number, max: number): number => Math.min(max, Math.max(0, v))
  const x1 = clip((c.x1 - lb.padX) / lb.scale, width)
  const y1 = clip((c.y1 - lb.padY) / lb.scale, height)
  const x2 = clip((c.x2 - lb.padX) / lb.scale, width)
  const y2 = clip((c.y2 - lb.padY) / lb.scale, height)
  return {
    classId: c.classId,
    conf: c.conf,
    x: (x1 + x2) / 2 / width,
    y: (y1 + y2) / 2 / height,
    w: (x2 - x1) / width,
    h: (y2 - y1) / height
  }
}

/** Detections above `conf`, confidence descending, normalized to the source image. */
export function decodeDetections(
  data: ArrayLike<number>,
  dims: readonly number[],
  input: InputSize,
  lb: Letterbox,
  conf: number
): Detection[] {
  const layout = outputLayout(dims, input)
  const [, rows, cols] = dims
  if (layout === 'end2end') {
    const found: Candidate[] = []
    for (let i = 0; i < rows * cols; i += cols) {
      if (!(data[i + 4] > conf)) continue
      found.push({ x1: data[i], y1: data[i + 1], x2: data[i + 2], y2: data[i + 3], conf: data[i + 4], classId: Math.round(data[i + 5]) })
    }
    return found.sort((a, b) => b.conf - a.conf).map((c) => toDetection(c, lb))
  }
  const candidates =
    layout === 'yolov5'
      ? rawCandidates(rows, cols - 5, 5, (a, r) => data[a * cols + r], conf)
      : rawCandidates(cols, rows - 4, 4, (a, r) => data[r * cols + a], conf)
  return suppress(candidates).map((c) => toDetection(c, lb))
}
