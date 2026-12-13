/**
 * TypeScript port of compare_labels.py's matching, so the renderer can re-compare an image after
 * its label is edited. MUST reproduce the Python results exactly for unedited labels:
 *
 *  - IoU on normalized xywh boxes (centre form), union = a.w*a.h + b.w*b.h - inter, 0 when union <= 0.
 *  - Class-agnostic greedy matching: all (gt, pred) pairs sorted by IoU DESCENDING (ties: Python's
 *    tuple sort is (iou, gi, pi) reversed, i.e. higher gi then higher pi first), stop at the first
 *    IoU < iouThr, skip pairs whose gt or pred is already used.
 *  - Row order: matched pairs in matching order ('correct' if same class, else 'confused'), then
 *    'missed' GT boxes in GT order (iou 0), then 'false_positive' predictions in pred order (iou 0).
 */
import type { GtBox, MatchRow, PredBox, XYWH } from '../domain'

/** IoU of two normalized centre-form boxes (same float operations as the Python script). */
export function iou(a: XYWH, b: XYWH): number {
  const iw = Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2))
  const ih = Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2))
  const inter = iw * ih
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

interface Pair {
  v: number
  gi: number
  pi: number
}

/** Descending (iou, gi, pi): Python's `sorted(..., reverse=True)` on the tuples. */
function comparePairs(a: Pair, b: Pair): number {
  return b.v - a.v || b.gi - a.gi || b.pi - a.pi
}

function allPairs(gt: readonly GtBox[], preds: readonly PredBox[]): Pair[] {
  const pairs: Pair[] = []
  gt.forEach((g, gi) => preds.forEach((p, pi) => pairs.push({ v: iou(g, p), gi, pi })))
  return pairs.sort(comparePairs)
}

/** Compares one image's ground truth with its predictions (see the file header for the rules). */
export function matchBoxes(gt: readonly GtBox[], preds: readonly PredBox[], iouThr: number): MatchRow[] {
  const usedG = new Set<number>()
  const usedP = new Set<number>()
  const rows: MatchRow[] = []
  for (const { v, gi, pi } of allPairs(gt, preds)) {
    if (v < iouThr) break
    if (usedG.has(gi) || usedP.has(pi)) continue
    usedG.add(gi)
    usedP.add(pi)
    const g = gt[gi]
    const p = preds[pi]
    rows.push({ result: g.classId === p.classId ? 'correct' : 'confused', gt: g, pred: p, iou: v })
  }
  gt.forEach((g, gi) => {
    if (!usedG.has(gi)) rows.push({ result: 'missed', gt: g, pred: null, iou: 0 })
  })
  preds.forEach((p, pi) => {
    if (!usedP.has(pi)) rows.push({ result: 'false_positive', gt: null, pred: p, iou: 0 })
  })
  return rows
}
