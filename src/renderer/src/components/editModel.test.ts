import { describe, expect, it } from 'vitest'
import { gt, pred } from '../testing/fixtures'
import {
  applyClass, clampZoom, copyPrediction, deleteBoxes, deleteSelected, focusPoint, isClick, MAX_ZOOM, maxZoomFor, pickBox, pickPred,
  dialogKeyAction, initEdit, isDirty, moveDraw, panScroll, pressDraw, releaseDraw, replaceWithPredictions, scrollToPlace, selectBox,
  SHIFT_CLICK_PX, stepZoom, viewPointAt, wheelZoom
} from './editModel'

const VIEW = { width: 1000, height: 800 }

describe('edit model', () => {
  it('decides click vs drag in view pixels', () => {
    expect(isClick(null, VIEW)).toBe(true)
    expect(isClick({ x1: 0.5, y1: 0.5, x2: 0.503, y2: 0.5 }, VIEW)).toBe(true)
    expect(isClick({ x1: 0.5, y1: 0.5, x2: 0.506, y2: 0.5 }, VIEW)).toBe(false)
  })
  it('picks the smallest GT box containing the point', () => {
    const big = { id: 'big', classId: 0, x: 0.5, y: 0.5, w: 0.8, h: 0.8 }
    const small = { id: 'small', classId: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }
    expect(pickBox([big, small], { x: 0.5, y: 0.5 })?.id).toBe('small')
    expect(pickBox([big, small], { x: 0.15, y: 0.5 })?.id).toBe('big')
    expect(pickBox([big, small], { x: 0.99, y: 0.99 })).toBeNull()
  })
  it('a click selects the box under it, or clears the selection on empty space', () => {
    const start = initEdit([gt('g0', 0, 0.3)])
    const hit = releaseDraw(pressDraw(start, { x: 0.3, y: 0.5 }), VIEW)
    expect(hit.selectedId).toBe('g0')
    const miss = releaseDraw(pressDraw(hit, { x: 0.9, y: 0.1 }), VIEW)
    expect(miss.selectedId).toBeNull()
  })
  it('re-classes the selected box', () => {
    const s = applyClass(selectBox(initEdit([gt('g0', 0, 0.3)]), 'g0'), 2)
    expect(s.boxes[0]?.classId).toBe(2)
  })
  it('does nothing without a selection or pending box', () => {
    const s = initEdit([gt('g0', 0, 0.3)])
    expect(applyClass(s, 1)).toBe(s)
  })
  it('draws a box, then a class assigns it', () => {
    let s = pressDraw(initEdit([]), { x: 0.2, y: 0.2 })
    s = releaseDraw(moveDraw(s, { x: 0.6, y: 0.4 }), VIEW)
    expect(s.pending?.w).toBeCloseTo(0.4)
    s = applyClass(s, 1)
    expect(s.boxes).toHaveLength(1)
    expect(s.boxes[0]).toMatchObject({ classId: 1, x: expect.closeTo(0.4) })
    expect(s.pending).toBeNull()
    expect(s.selectedId).toBe(s.boxes[0]?.id)
  })
  it('treats a tiny drag as a click', () => {
    const s = releaseDraw(moveDraw(pressDraw(initEdit([]), { x: 0.2, y: 0.2 }), { x: 0.2001, y: 0.2 }), VIEW)
    expect(s.pending).toBeNull()
  })
  it('deletes the selection', () => {
    const s = deleteSelected(selectBox(initEdit([gt('g0', 0, 0.3)]), 'g0'))
    expect(s.boxes).toHaveLength(0)
  })
  it('deletes boxes by id and clears a deleted selection', () => {
    const start = selectBox(initEdit([gt('g0', 0, 0.1), gt('g1', 1, 0.3), gt('g2', 1, 0.5)]), 'g1')
    const s = deleteBoxes(start, ['g1', 'g2'])
    expect(s.boxes.map((b) => b.id)).toEqual(['g0'])
    expect(s.selectedId).toBeNull()
    expect(deleteBoxes(start, ['g0']).selectedId).toBe('g1')
    expect(deleteBoxes(start, [])).toBe(start)
  })
  it('uses predictions as label and tracks dirtiness', () => {
    const original = [gt('g0', 0, 0.3)]
    const s = replaceWithPredictions(initEdit(original), [pred('p0', 1, 0.5)])
    expect(s.boxes[0]).toMatchObject({ classId: 1, x: 0.5 })
    expect(isDirty(original, s.boxes)).toBe(true)
    expect(isDirty(original, initEdit(original).boxes)).toBe(false)
  })
  it('maps dialog keys: class keys win, Delete, Ctrl+S', () => {
    const map = new Map([['D', 1]])
    const e = { ctrlKey: false, metaKey: false, altKey: false }
    expect(dialogKeyAction({ key: 'd', ...e }, map)).toEqual({ kind: 'class', classId: 1 })
    expect(dialogKeyAction({ key: 'Delete', ...e }, map)).toEqual({ kind: 'delete' })
    expect(dialogKeyAction({ key: 's', ...e, ctrlKey: true }, map)).toEqual({ kind: 'save' })
    expect(dialogKeyAction({ key: 'x', ...e }, map)).toBeNull()
  })
  it('maps Ctrl+X (and Cmd+X, either case) to the crop action', () => {
    const e = { ctrlKey: false, metaKey: false, altKey: false }
    const map = new Map([['X', 1]])
    expect(dialogKeyAction({ key: 'x', ...e, ctrlKey: true }, map)).toEqual({ kind: 'crop' })
    expect(dialogKeyAction({ key: 'X', ...e, ctrlKey: true }, map)).toEqual({ kind: 'crop' })
    expect(dialogKeyAction({ key: 'x', ...e, metaKey: true }, map)).toEqual({ kind: 'crop' })
    expect(dialogKeyAction({ key: 'x', ...e }, map)).toEqual({ kind: 'class', classId: 1 })
  })
  it('maps Ctrl+H to hiding / showing the class map; plain H stays a class key', () => {
    const e = { ctrlKey: false, metaKey: false, altKey: false }
    const map = new Map([['H', 2]])
    expect(dialogKeyAction({ key: 'h', ...e, ctrlKey: true }, map)).toEqual({ kind: 'toggleMap' })
    expect(dialogKeyAction({ key: 'H', ...e, ctrlKey: true }, map)).toEqual({ kind: 'toggleMap' })
    expect(dialogKeyAction({ key: 'h', ...e }, map)).toEqual({ kind: 'class', classId: 2 })
  })
})

describe('edit zoom', () => {
  it('maps Ctrl +, =, -, _ and 0 to zoom actions', () => {
    const e = { ctrlKey: true, metaKey: false, altKey: false }
    const map = new Map<string, number>()
    expect(dialogKeyAction({ key: '+', ...e }, map)).toEqual({ kind: 'zoom', dir: 1 })
    expect(dialogKeyAction({ key: '=', ...e }, map)).toEqual({ kind: 'zoom', dir: 1 })
    expect(dialogKeyAction({ key: '-', ...e }, map)).toEqual({ kind: 'zoom', dir: -1 })
    expect(dialogKeyAction({ key: '_', ...e }, map)).toEqual({ kind: 'zoom', dir: -1 })
    expect(dialogKeyAction({ key: '0', ...e }, map)).toEqual({ kind: 'zoom', dir: 0 })
    expect(dialogKeyAction({ key: '+', ...e, ctrlKey: false }, map)).toBeNull()
  })
  it('maps A to save + train (over a class using A) and Ctrl+D to save + test', () => {
    const e = { ctrlKey: false, metaKey: false, altKey: false }
    const map = new Map([['A', 4], ['D', 1]])
    expect(dialogKeyAction({ key: 'a', ...e }, map)).toEqual({ kind: 'saveMove', to: 'train' })
    expect(dialogKeyAction({ key: 'A', ...e }, map)).toEqual({ kind: 'saveMove', to: 'train' })
    expect(dialogKeyAction({ key: 'd', ...e, ctrlKey: true }, map)).toEqual({ kind: 'saveMove', to: 'test' })
    expect(dialogKeyAction({ key: 'v', ...e, ctrlKey: true }, map)).toEqual({ kind: 'saveMove', to: 'validation' })
    expect(dialogKeyAction({ key: 'd', ...e }, map)).toEqual({ kind: 'class', classId: 1 })
    expect(dialogKeyAction({ key: 'a', ...e, altKey: true }, map)).toBeNull()
  })
  it('steps through the levels and stays within 1..max', () => {
    expect(stepZoom(1, 1, 8)).toBe(1.25)
    expect(stepZoom(1.3, 1, 8)).toBe(1.5)
    expect(stepZoom(1.3, -1, 8)).toBe(1.25)
    expect(stepZoom(1, -1, 8)).toBe(1)
    expect(stepZoom(4, 1, 4.5)).toBe(4.5)
    expect(stepZoom(8, 1, 8)).toBe(MAX_ZOOM)
    expect(stepZoom(3, 0, 8)).toBe(1)
    expect(clampZoom(Number.NaN, 8)).toBe(1)
    expect(clampZoom(0.2, 8)).toBe(1)
  })
  it('caps the zoom by canvas size and never goes below 1', () => {
    expect(maxZoomFor({ width: 1000, height: 800 })).toBeCloseTo(Math.sqrt(16_000_000 / 800_000))
    expect(maxZoomFor({ width: 200, height: 100 })).toBe(MAX_ZOOM)
    expect(maxZoomFor({ width: 1000, height: 800 }, 2)).toBeLessThan(maxZoomFor({ width: 1000, height: 800 }))
    expect(maxZoomFor({ width: 0, height: 0 })).toBe(1)
    expect(maxZoomFor({ width: 9000, height: 9000 })).toBe(1)
  })
  it('keeps the pending, else the selected box as zoom focus', () => {
    const s = selectBox(initEdit([gt('g0', 0, 0.3)]), 'g0')
    expect(focusPoint(s)).toEqual({ x: 0.3, y: 0.5 })
    expect(focusPoint(initEdit([]))).toBeNull()
    expect(focusPoint({ ...s, pending: { x: 0.7, y: 0.2, w: 0.1, h: 0.1 } })).toEqual({ x: 0.7, y: 0.2 })
  })
  it('converts between the view centre and scroll offsets', () => {
    const box = { clientWidth: 500, clientHeight: 400 }
    const content = { width: 2000, height: 1600 }
    const to = scrollToPlace({ x: 0.25, y: 0.5 }, box, content)
    expect(to).toEqual({ left: 250, top: 600 })
    expect(viewPointAt({ ...box, scrollLeft: to.left, scrollTop: to.top }, content)).toEqual({ x: 0.25, y: 0.5 })
    // a view smaller than the box is centred: its middle is the box middle
    expect(viewPointAt({ ...box, scrollLeft: 0, scrollTop: 0 }, { width: 300, height: 200 })).toEqual({ x: 0.5, y: 0.5 })
    expect(scrollToPlace({ x: 0, y: 0 }, box, content)).toEqual({ left: 0, top: 0 })
  })
  it('keeps the image point under the mouse in place when the zoom changes', () => {
    const box = { clientWidth: 500, clientHeight: 400 }
    const mouse = { x: 120, y: 300 }
    const p = viewPointAt({ ...box, scrollLeft: 100, scrollTop: 50 }, { width: 1000, height: 800 }, mouse)
    expect(p).toEqual({ x: 0.22, y: 0.4375 })
    const bigger = { width: 1500, height: 1200 }
    const to = scrollToPlace(p, box, bigger, mouse)
    expect(to).toEqual({ left: 210, top: 225 })
    expect(viewPointAt({ ...box, scrollLeft: to.left, scrollTop: to.top }, bigger, mouse)).toEqual(p)
    // from the fitted (centred, padded) view: x can follow the mouse, y is held at the top edge
    const fromFit = viewPointAt({ ...box, scrollLeft: 0, scrollTop: 0 }, { width: 300, height: 200 }, { x: 250, y: 150 })
    expect(fromFit).toEqual({ x: 0.5, y: 0.25 })
    expect(scrollToPlace(fromFit, box, { width: 600, height: 480 }, { x: 250, y: 150 })).toEqual({ left: 50, top: 0 })
  })
  it('Shift + drag: the image follows the mouse', () => {
    const start = { x: 500, y: 400, left: 300, top: 200 }
    expect(panScroll(start, { x: 450, y: 420 })).toEqual({ left: 350, top: 180 })
    expect(panScroll(start, { x: 900, y: 700 })).toEqual({ left: 0, top: 0 })
  })
  it('turns Ctrl + wheel into a smooth zoom', () => {
    expect(wheelZoom(1, -100, 0, 8)).toBeCloseTo(Math.exp(0.2))
    expect(wheelZoom(2, 100, 0, 8)).toBeCloseTo(2 / Math.exp(0.2))
    expect(wheelZoom(1, 100, 0, 8)).toBe(1)
    expect(wheelZoom(1, -3, 1, 8)).toBeCloseTo(Math.exp(0.198))
    expect(wheelZoom(1, -10000, 0, 8)).toBeCloseTo(Math.exp(0.6))
    expect(wheelZoom(7.9, -300, 0, 8)).toBe(8)
    expect(wheelZoom(3, -100, 0, 2.5)).toBe(2.5)
  })
})

describe('panScroll', () => {
  it('keeps the scroll when the mouse did not move', () => {
    expect(panScroll({ x: 100, y: 100, left: 50, top: 60 }, { x: 100, y: 100 })).toEqual({ left: 50, top: 60 })
  })
  it('dragging left and up scrolls right and down', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 450, y: 350 })).toEqual({ left: 350, top: 250 })
  })
  it('dragging right and down scrolls left and up', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 600, y: 450 })).toEqual({ left: 200, top: 150 })
  })
  it('a horizontal-only move keeps the top', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 420, y: 400 })).toEqual({ left: 380, top: 200 })
  })
  it('clamps at 0 on both axes', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 900, y: 700 })).toEqual({ left: 0, top: 0 })
  })
  it('clamps only the axis that would go negative', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 900, y: 390 })).toEqual({ left: 0, top: 210 })
  })
  it('exactly reaching 0 gives 0', () => {
    expect(panScroll({ x: 500, y: 400, left: 300, top: 200 }, { x: 800, y: 600 })).toEqual({ left: 0, top: 0 })
  })
  it('does not change the start object', () => {
    const start = { x: 500, y: 400, left: 300, top: 200 }
    panScroll(start, { x: 450, y: 350 })
    expect(start).toEqual({ x: 500, y: 400, left: 300, top: 200 })
  })
})

describe('copy a prediction', () => {
  const big = { id: 'pb', classId: 0, conf: 0.9, x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
  const small = { id: 'ps', classId: 2, conf: 0.7, x: 0.5, y: 0.5, w: 0.25, h: 0.25 }

  it('a Shift click is at most 4 px', () => {
    expect(SHIFT_CLICK_PX).toBe(4)
  })
  it('pickPred picks the smallest prediction containing the point', () => {
    expect(pickPred([big, small], { x: 0.5, y: 0.5 })?.id).toBe('ps')
    expect(pickPred([small, big], { x: 0.5, y: 0.5 })?.id).toBe('ps')
    expect(pickPred([big, small], { x: 0.3, y: 0.5 })?.id).toBe('pb')
  })
  it('pickPred returns null outside all predictions or with none', () => {
    expect(pickPred([big, small], { x: 0.9, y: 0.9 })).toBeNull()
    expect(pickPred([big, small], { x: 0.5, y: 0.1 })).toBeNull()
    expect(pickPred([], { x: 0.5, y: 0.5 })).toBeNull()
  })
  it('pickPred counts edges as inside', () => {
    expect(pickPred([big], { x: 0.25, y: 0.5 })?.id).toBe('pb')
    expect(pickPred([big], { x: 0.75, y: 0.75 })?.id).toBe('pb')
    expect(pickPred([big], { x: 0.5, y: 0.25 })?.id).toBe('pb')
    expect(pickPred([big], { x: 0.76, y: 0.5 })).toBeNull()
  })
  it('appends one box with the exact geometry and class, no conf', () => {
    const start = initEdit([gt('g0', 0, 0.3)])
    const p = pred('p0', 1, 0.7, 0.42)
    const s = copyPrediction(start, p)
    expect(s.boxes).toHaveLength(2)
    expect(s.boxes[1]).toEqual({ id: 'new-1', classId: 1, x: p.x, y: p.y, w: p.w, h: p.h })
    expect(s.boxes[1]).not.toHaveProperty('conf')
  })
  it('takes the id from nextId, increments it, selects the new box and clears pending', () => {
    const start = { ...initEdit([]), nextId: 7, pending: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, selectedId: null }
    const s = copyPrediction(start, pred('p0', 2, 0.5))
    expect(s.boxes[0]?.id).toBe('new-7')
    expect(s.nextId).toBe(8)
    expect(s.selectedId).toBe('new-7')
    expect(s.pending).toBeNull()
    expect(s.anchor).toBeNull()
    expect(s.draft).toBeNull()
  })
  it('leaves the existing boxes untouched', () => {
    const start = selectBox(initEdit([gt('g0', 0, 0.3), gt('g1', 1, 0.6)]), 'g0')
    const before = start.boxes.map((b) => ({ ...b }))
    const s = copyPrediction(start, pred('p0', 2, 0.5))
    expect(s.boxes.slice(0, 2)).toEqual(before)
    expect(s.boxes[0]).toBe(start.boxes[0])
    expect(start.boxes).toHaveLength(2)
  })
  it('two copies of the same prediction get different ids', () => {
    const p = pred('p0', 1, 0.5)
    const s = copyPrediction(copyPrediction(initEdit([]), p), p)
    expect(s.boxes.map((b) => b.id)).toEqual(['new-1', 'new-2'])
    expect(s.selectedId).toBe('new-2')
  })
  it('the result is dirty versus the original label', () => {
    const original = [gt('g0', 0, 0.3)]
    const s = copyPrediction(initEdit(original), pred('p0', 0, 0.3))
    expect(isDirty(original, s.boxes)).toBe(true)
  })
})
