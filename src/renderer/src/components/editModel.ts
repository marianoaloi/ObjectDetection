/** Pure state machine of the label edit dialog (all coordinates normalized 0..1). */
import type { GtBox, PredBox, XYWH } from '@shared/domain'

export interface NormRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface EditState {
  boxes: GtBox[]
  selectedId: string | null
  /** Drag in progress. */
  anchor: { x: number; y: number } | null
  draft: NormRect | null
  /** A finished drag waiting for a class (key or button). */
  pending: XYWH | null
  nextId: number
}

/** A drag shorter than this (either edge, fraction of the image) is a click. */
export const MIN_EDGE = 0.005

export function initEdit(gt: readonly GtBox[]): EditState {
  return { boxes: gt.map((b) => ({ ...b })), selectedId: null, anchor: null, draft: null, pending: null, nextId: 1 }
}

export function selectBox(state: EditState, id: string | null): EditState {
  return { ...state, selectedId: id, pending: id === null ? state.pending : null }
}

export function pressDraw(state: EditState, p: { x: number; y: number }): EditState {
  return { ...state, anchor: p, draft: null }
}

export function moveDraw(state: EditState, p: { x: number; y: number }): EditState {
  if (state.anchor === null) return state
  return { ...state, draft: { x1: state.anchor.x, y1: state.anchor.y, x2: p.x, y2: p.y } }
}

export function rectToBox(r: NormRect): XYWH {
  const x1 = Math.min(r.x1, r.x2)
  const y1 = Math.min(r.y1, r.y2)
  const w = Math.abs(r.x2 - r.x1)
  const h = Math.abs(r.y2 - r.y1)
  return { x: x1 + w / 2, y: y1 + h / 2, w, h }
}

/** A press-release that moved less than this many view pixels is a click, not a drag. */
export const CLICK_PX = 4

export interface ViewSize {
  width: number
  height: number
}

/** True when the drag stayed within CLICK_PX of its anchor (view pixels). */
export function isClick(draft: NormRect | null, view: ViewSize): boolean {
  if (draft === null) return true
  const dx = Math.abs(draft.x2 - draft.x1) * view.width
  const dy = Math.abs(draft.y2 - draft.y1) * view.height
  return Math.max(dx, dy) < CLICK_PX
}

/** The smallest-area GT box containing the point, or null. Predictions are never candidates. */
export function pickBox(boxes: readonly GtBox[], p: { x: number; y: number }): GtBox | null {
  let best: GtBox | null = null
  for (const b of boxes) {
    const inside = Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.y - b.y) <= b.h / 2
    if (inside && (best === null || b.w * b.h < best.w * best.h)) best = b
  }
  return best
}

/** Finishes a gesture: a click selects the smallest box under the press (or clears), a drag makes a pending box. */
export function releaseDraw(state: EditState, view: ViewSize): EditState {
  const { draft, anchor } = state
  const base = { ...state, anchor: null, draft: null }
  if (anchor === null) return base
  if (isClick(draft, view)) {
    const hit = pickBox(state.boxes, anchor)
    return { ...base, selectedId: hit?.id ?? null, pending: null }
  }
  const box = rectToBox(draft as NormRect)
  if (box.w < MIN_EDGE || box.h < MIN_EDGE) return base
  return { ...base, pending: box, selectedId: null }
}

/** A class key/button: classifies the pending new box, else re-classes the selected one. */
export function applyClass(state: EditState, classId: number): EditState {
  if (state.pending !== null) {
    const id = `new-${String(state.nextId)}`
    const box: GtBox = { id, classId, ...state.pending }
    return { ...state, boxes: [...state.boxes, box], selectedId: id, pending: null, nextId: state.nextId + 1 }
  }
  if (state.selectedId === null) return state
  return {
    ...state,
    boxes: state.boxes.map((b) => (b.id === state.selectedId ? { ...b, classId } : b))
  }
}

export function deleteSelected(state: EditState): EditState {
  if (state.pending !== null) return { ...state, pending: null }
  if (state.selectedId === null) return state
  return { ...state, boxes: state.boxes.filter((b) => b.id !== state.selectedId), selectedId: null }
}

/** Replaces the label with the predictions (ids renumbered, confidence dropped). */
export function replaceWithPredictions(state: EditState, preds: readonly PredBox[]): EditState {
  const boxes = preds.map<GtBox>((p, i) => ({ id: `new-${String(state.nextId + i)}`, classId: p.classId, x: p.x, y: p.y, w: p.w, h: p.h }))
  return { ...state, boxes, selectedId: null, pending: null, nextId: state.nextId + preds.length }
}

export function isDirty(original: readonly GtBox[], boxes: readonly GtBox[]): boolean {
  if (original.length !== boxes.length) return true
  return boxes.some((b, i) => {
    const o = original[i]
    return o === undefined || o.classId !== b.classId || o.x !== b.x || o.y !== b.y || o.w !== b.w || o.h !== b.h
  })
}

export function dialogKeyAction(
  event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  classByKey: ReadonlyMap<string, number>
): { kind: 'class'; classId: number } | { kind: 'delete' } | { kind: 'save' } | null {
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 's' ? { kind: 'save' } : null
  if (event.altKey) return null
  if (event.key === 'Delete') return { kind: 'delete' }
  const classId = classByKey.get(event.key.toUpperCase())
  return classId === undefined ? null : { kind: 'class', classId }
}
