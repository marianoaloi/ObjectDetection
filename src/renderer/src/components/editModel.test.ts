import { describe, expect, it } from 'vitest'
import { gt, pred } from '../testing/fixtures'
import {
  applyClass, clampZoom, deleteSelected, focusPoint, isClick, MAX_ZOOM, maxZoomFor, pickBox, dialogKeyAction, initEdit,
  isDirty, moveDraw, pressDraw, releaseDraw, replaceWithPredictions, scrollToCenter, selectBox, stepZoom,
  viewCenterPoint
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
    const to = scrollToCenter({ x: 0.25, y: 0.5 }, box, content)
    expect(to).toEqual({ left: 250, top: 600 })
    expect(viewCenterPoint({ ...box, scrollLeft: to.left, scrollTop: to.top }, content)).toEqual({ x: 0.25, y: 0.5 })
    // a view smaller than the box is centred: its middle is the box middle
    expect(viewCenterPoint({ ...box, scrollLeft: 0, scrollTop: 0 }, { width: 300, height: 200 })).toEqual({ x: 0.5, y: 0.5 })
    expect(scrollToCenter({ x: 0, y: 0 }, box, content)).toEqual({ left: 0, top: 0 })
  })
})
