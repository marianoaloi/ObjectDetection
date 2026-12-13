/** Turns an image's match rows into drawable shapes (normalized boxes + style). Pure. */
import type { BoxResult, MatchRow, XYWH } from '@shared/domain'

export const RESULT_COLORS: Readonly<Record<BoxResult, string>> = {
  correct: '#4caf50',
  confused: '#ff9800',
  missed: '#f44336',
  false_positive: '#e040fb'
}

export const SELECTED_COLOR = '#ffffff'

export interface Shape {
  id: string
  box: XYWH
  color: string
  dashed: boolean
  strokeWidth: number
  tag: string | null
  /** Put the tag under the box's bottom edge (predictions, so it never covers a GT tag). */
  tagBelow?: boolean
}

export type ClassNames = (classId: number) => string

export interface ShapeOptions {
  showGt: boolean
  showPred: boolean
  hideTags: boolean
}

const pct = (conf: number): string => String(Math.round(conf * 100))

function gtShape(row: MatchRow, name: ClassNames, hideTags: boolean): Shape | null {
  const { gt, pred } = row
  if (gt === null) return null
  const gtName = name(gt.classId)
  let tag = gtName
  if (row.result === 'confused' && pred !== null) tag = `${gtName}→${name(pred.classId)}`
  if (row.result === 'missed') tag = `${gtName} (missed)`
  return {
    id: `gt:${gt.id}`,
    box: gt,
    color: RESULT_COLORS[row.result],
    dashed: false,
    strokeWidth: 3,
    tag: hideTags ? null : tag
  }
}

function predShape(row: MatchRow, name: ClassNames, hideTags: boolean): Shape | null {
  const { pred } = row
  if (pred === null) return null
  const fp = row.result === 'false_positive'
  return {
    id: `pred:${pred.id}`,
    box: pred,
    color: RESULT_COLORS[row.result],
    dashed: true,
    strokeWidth: fp ? 3 : 1.5,
    tag: fp && !hideTags ? `${name(pred.classId)} ${pct(pred.conf)}` : null
  }
}

/** Predictions are drawn after (above) the GT boxes. */
export function buildShapes(rows: readonly MatchRow[], name: ClassNames, opts: ShapeOptions): Shape[] {
  const out: Shape[] = []
  if (opts.showGt) for (const r of rows) pushIf(out, gtShape(r, name, opts.hideTags))
  if (opts.showPred) for (const r of rows) pushIf(out, predShape(r, name, opts.hideTags))
  return out
}

function pushIf(list: Shape[], shape: Shape | null): void {
  if (shape !== null) list.push(shape)
}

/** Normalized centre box -> pixel rect in a view of the given size. */
export function toViewRect(box: XYWH, width: number, height: number) {
  return {
    x: (box.x - box.w / 2) * width,
    y: (box.y - box.h / 2) * height,
    w: box.w * width,
    h: box.h * height
  }
}
