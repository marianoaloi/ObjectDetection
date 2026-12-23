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

/** Removes the boxes with these ids (the class panel's Shift+click); clears a removed selection. */
export function deleteBoxes(state: EditState, ids: readonly string[]): EditState {
  if (ids.length === 0) return state
  const gone = new Set(ids)
  const selectedId = state.selectedId !== null && gone.has(state.selectedId) ? null : state.selectedId
  return { ...state, boxes: state.boxes.filter((b) => !gone.has(b.id)), selectedId }
}

/** Replaces the label with the predictions (ids renumbered, confidence dropped). */
export function replaceWithPredictions(state: EditState, preds: readonly PredBox[]): EditState {
  const boxes = preds.map<GtBox>((p, i) => ({ id: `new-${String(state.nextId + i)}`, classId: p.classId, x: p.x, y: p.y, w: p.w, h: p.h }))
  return { ...state, boxes, selectedId: null, pending: null, nextId: state.nextId + preds.length }
}

/** A Shift press that moves less than this many CSS pixels is a click (copy a prediction), else a pan. */
export const SHIFT_CLICK_PX = 4

/** The smallest-area prediction containing the point (edges count as inside), or null. */
export function pickPred(preds: readonly PredBox[], p: { x: number; y: number }): PredBox | null {
  let best: PredBox | null = null
  for (const b of preds) {
    const inside = Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.y - b.y) <= b.h / 2
    if (inside && (best === null || b.w * b.h < best.w * best.h)) best = b
  }
  return best
}

/** Copies a prediction into the label as a new box and selects it; existing boxes are untouched. */
export function copyPrediction(state: EditState, pred: PredBox): EditState {
  const id = `new-${String(state.nextId)}`
  const box: GtBox = { id, classId: pred.classId, x: pred.x, y: pred.y, w: pred.w, h: pred.h }
  return { ...state, boxes: [...state.boxes, box], selectedId: id, pending: null, anchor: null, draft: null, nextId: state.nextId + 1 }
}

export function isDirty(original: readonly GtBox[], boxes: readonly GtBox[]): boolean {
  if (original.length !== boxes.length) return true
  return boxes.some((b, i) => {
    const o = original[i]
    return o === undefined || o.classId !== b.classId || o.x !== b.x || o.y !== b.y || o.w !== b.w || o.h !== b.h
  })
}

export type DialogKeyAction =
  | { kind: 'class'; classId: number }
  | { kind: 'delete' }
  | { kind: 'save' }
  /** 1 = zoom in, -1 = zoom out, 0 = back to fit. */
  | { kind: 'zoom'; dir: 1 | -1 | 0 }
  /** Save the label (if changed), close, and move the image. */
  | { kind: 'saveMove'; to: 'train' | 'test' | 'validation' }
  /** Open the crop / adjust / rotate dialog. */
  | { kind: 'crop' }
  /** Hide / show the class map over the image. */
  | { kind: 'toggleMap' }

/** In the dialog A saves + sends to train; it wins over a class that also uses A. */
export const SAVE_TRAIN_KEY = 'A'

function ctrlKeyAction(key: string): DialogKeyAction | null {
  switch (key.toLowerCase()) {
    case 's': return { kind: 'save' }
    case 'd': return { kind: 'saveMove', to: 'test' }
    case 'v': return { kind: 'saveMove', to: 'validation' }
    case 'x': return { kind: 'crop' }
    case 'h': return { kind: 'toggleMap' }
    case '+':
    case '=': return { kind: 'zoom', dir: 1 }
    case '-':
    case '_': return { kind: 'zoom', dir: -1 }
    case '0': return { kind: 'zoom', dir: 0 }
    default: return null
  }
}

export function dialogKeyAction(
  event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  classByKey: ReadonlyMap<string, number>
): DialogKeyAction | null {
  if (event.ctrlKey || event.metaKey) return ctrlKeyAction(event.key)
  if (event.altKey) return null
  if (event.key === 'Delete') return { kind: 'delete' }
  if (event.key.toUpperCase() === SAVE_TRAIN_KEY) return { kind: 'saveMove', to: 'train' }
  const classId = classByKey.get(event.key.toUpperCase())
  return classId === undefined ? null : { kind: 'class', classId }
}

// ---- Zoom (1 = image fitted to the view) ----

export const MIN_ZOOM = 1
export const MAX_ZOOM = 8
/** Ctrl +/- steps through these levels. */
export const ZOOM_LEVELS: readonly number[] = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8]
/** Device pixels one zoomed canvas layer may use; caps the zoom of large views. */
export const MAX_CANVAS_PIXELS = 16_000_000

/** Highest zoom for a fitted view of this size, so the canvas stays within MAX_CANVAS_PIXELS. */
export function maxZoomFor(fit: ViewSize, pixelRatio = 1): number {
  const area = fit.width * fit.height * pixelRatio * pixelRatio
  if (!(area > 0)) return MIN_ZOOM
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.sqrt(MAX_CANVAS_PIXELS / area)))
}

export function clampZoom(zoom: number, max: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM
  return Math.min(Math.max(MIN_ZOOM, max), Math.max(MIN_ZOOM, zoom))
}

/** The next zoom level up (dir 1) or down (dir -1), or fit (dir 0). */
export function stepZoom(zoom: number, dir: 1 | -1 | 0, max: number): number {
  if (dir === 0) return MIN_ZOOM
  const next =
    dir > 0
      ? ZOOM_LEVELS.find((l) => l > zoom + 1e-6) ?? MAX_ZOOM
      : [...ZOOM_LEVELS].reverse().find((l) => l < zoom - 1e-6) ?? MIN_ZOOM
  return clampZoom(next, max)
}

/** Where zooming should stay put: the pending or selected box, else null (use the view centre). */
export function focusPoint(state: EditState): { x: number; y: number } | null {
  if (state.pending !== null) return { x: state.pending.x, y: state.pending.y }
  const box = state.boxes.find((b) => b.id === state.selectedId)
  return box === undefined ? null : { x: box.x, y: box.y }
}

export interface ScrollView {
  scrollLeft: number
  scrollTop: number
  clientWidth: number
  clientHeight: number
}

/** A view smaller than its scroll box is centred in it; this is the gap on each side. */
const pad = (client: number, content: number): number => Math.max(0, (client - content) / 2)
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/** A spot inside the scroll box, in px from its top-left corner (e.g. the mouse). */
export interface ViewSpot {
  x: number
  y: number
}

const centre = (view: Pick<ScrollView, 'clientWidth' | 'clientHeight'>): ViewSpot => ({
  x: view.clientWidth / 2,
  y: view.clientHeight / 2
})

/** The image point (0..1) shown at `at` in the scroll box (default: its centre). */
export function viewPointAt(view: ScrollView, content: ViewSize, at: ViewSpot = centre(view)): { x: number; y: number } {
  return {
    x: clamp01((view.scrollLeft + at.x - pad(view.clientWidth, content.width)) / Math.max(1, content.width)),
    y: clamp01((view.scrollTop + at.y - pad(view.clientHeight, content.height)) / Math.max(1, content.height))
  }
}

/** Scroll offsets that show image point p at `at` (default: the centre); the browser clamps the far end. */
export function scrollToPlace(
  p: { x: number; y: number },
  view: Pick<ScrollView, 'clientWidth' | 'clientHeight'>,
  content: ViewSize,
  at: ViewSpot = centre(view)
): { left: number; top: number } {
  return {
    left: Math.max(0, p.x * content.width + pad(view.clientWidth, content.width) - at.x),
    top: Math.max(0, p.y * content.height + pad(view.clientHeight, content.height) - at.y)
  }
}

/** Shift + drag: scroll offsets that make the image follow the mouse (the browser clamps them). */
export function panScroll(
  start: { x: number; y: number; left: number; top: number },
  now: { x: number; y: number }
): { left: number; top: number } {
  return { left: Math.max(0, start.left - (now.x - start.x)), top: Math.max(0, start.top - (now.y - start.y)) }
}

/** Zoom factor per wheel pixel: one mouse notch (100 px) is about x1.22, close to a Ctrl + step. */
export const WHEEL_ZOOM_RATE = 0.002

/**
 * Ctrl + wheel: wheel up (negative deltaY) zooms in. Exponential, so touchpad pinches (small
 * deltas) zoom smoothly. deltaMode 1 = lines, 2 = pages; one event moves at most 3 notches.
 */
export function wheelZoom(zoom: number, deltaY: number, deltaMode: number, max: number): number {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 800 : deltaY
  const step = Math.min(300, Math.max(-300, px))
  return clampZoom(zoom * Math.exp(-step * WHEEL_ZOOM_RATE), max)
}
