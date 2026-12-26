import { describe, expect, it } from 'vitest'
import type { ImageEdit } from '../domain'
import { applyEdits, clampCrop, editBoxes, editedSize, isNeutralEdit } from './imageEdit'

const NEUTRAL: ImageEdit = { crop: null, bright: null, contrast: null, transpose: null }
const edit = (patch: Partial<ImageEdit>): ImageEdit => ({ ...NEUTRAL, ...patch })
const WIDE = { width: 200, height: 100 }
const SQUARE = { width: 100, height: 100 }

interface Box {
  id: string
  classId: number
  conf?: number
  x: number
  y: number
  w: number
  h: number
}

function expectBox(actual: Box | undefined, expected: Partial<Box>): void {
  expect(actual).toBeDefined()
  for (const [key, value] of Object.entries(expected)) {
    const got = actual?.[key as keyof Box]
    if (typeof value === 'number') expect(got).toBeCloseTo(value, 6)
    else expect(got).toBe(value)
  }
}

describe('isNeutralEdit', () => {
  it('is neutral only without crop and with neutral or null adjustments', () => {
    expect(isNeutralEdit(NEUTRAL)).toBe(true)
    expect(isNeutralEdit(edit({ bright: 0, contrast: 1, transpose: 0 }))).toBe(true)
    expect(isNeutralEdit(edit({ crop: { x: 0, y: 0, w: 10, h: 10 } }))).toBe(false)
    expect(isNeutralEdit(edit({ bright: 0.1 }))).toBe(false)
    expect(isNeutralEdit(edit({ contrast: 1.5 }))).toBe(false)
    expect(isNeutralEdit(edit({ transpose: 45 }))).toBe(false)
    expect(isNeutralEdit(edit({ paint: [] }))).toBe(true)
    expect(isNeutralEdit(edit({ paint: [{ size: 4, points: [1, 1] }] }))).toBe(false)
  })
})

describe('clampCrop / editedSize', () => {
  it('clamps an overhanging crop and refuses one outside the image', () => {
    expect(clampCrop({ x: 150, y: 50, w: 100, h: 100 }, WIDE)).toEqual({ x: 150, y: 50, w: 50, h: 50 })
    expect(clampCrop({ x: 200, y: 0, w: 10, h: 10 }, WIDE)).toBeNull()
    expect(clampCrop({ x: 0, y: 100, w: 10, h: 10 }, WIDE)).toBeNull()
  })
  it('is the crop size with a crop, the same canvas otherwise', () => {
    expect(editedSize(WIDE, edit({ crop: { x: 50, y: 0, w: 100, h: 100 } }))).toEqual({ width: 100, height: 100 })
    expect(editedSize(WIDE, edit({ crop: { x: 150, y: 50, w: 100, h: 100 } }))).toEqual({ width: 50, height: 50 })
    expect(editedSize(WIDE, edit({ transpose: -90 }))).toEqual(WIDE)
    expect(editedSize(WIDE, edit({ bright: 0.2 }))).toEqual(WIDE)
  })
})

describe('editBoxes with a crop', () => {
  const crop = edit({ crop: { x: 50, y: 0, w: 100, h: 100 } })
  const inside: Box = { id: 'in', classId: 3, conf: 0.7, x: 0.5, y: 0.5, w: 0.2, h: 0.2 } // px 80..120 x 40..60
  const partial: Box = { id: 'part', classId: 1, x: 0.25, y: 0.5, w: 0.2, h: 0.2 } // px 30..70: clipped to 50..70
  const outside: Box = { id: 'out', classId: 0, x: 0.1, y: 0.5, w: 0.1, h: 0.1 } // px 10..30

  it('clips to the crop, renormalizes, drops boxes outside, keeps extra fields', () => {
    const out = editBoxes([inside, partial, outside], WIDE, crop)
    expect(out.map((b) => b.id)).toEqual(['in', 'part'])
    expectBox(out[0], { id: 'in', classId: 3, conf: 0.7, x: 0.5, y: 0.5, w: 0.4, h: 0.2 })
    expectBox(out[1], { id: 'part', classId: 1, x: 0.1, y: 0.5, w: 0.2, h: 0.2 })
  })
  it('ignores the rotation when there is a crop', () => {
    const out = editBoxes([inside], WIDE, edit({ crop: { x: 50, y: 0, w: 100, h: 100 }, transpose: -90 }))
    expectBox(out[0], { x: 0.5, y: 0.5, w: 0.4, h: 0.2 })
  })
  it('uses the clamped crop and returns nothing for a crop outside the image', () => {
    const out = editBoxes([inside], WIDE, edit({ crop: { x: 100, y: 50, w: 500, h: 500 } }))
    // clamped to 100x50 at (100,50): box px 100..120 x 50..60
    expectBox(out[0], { x: 0.1, y: 0.1, w: 0.2, h: 0.2 })
    expect(editBoxes([inside], WIDE, edit({ crop: { x: 300, y: 0, w: 10, h: 10 } }))).toEqual([])
  })
  it('drops a box that only grazes the crop (under one pixel)', () => {
    // box px 40..60 wide; the crop starts at 59.5, so only half a pixel of it is inside
    const graze = { id: 'g', classId: 0, x: 0.25, y: 0.5, w: 0.1, h: 0.2 }
    expect(editBoxes([graze], WIDE, edit({ crop: { x: 59, y: 0, w: 100, h: 100 } }))).toHaveLength(1)
    expect(editBoxes([graze], WIDE, edit({ crop: { x: 60, y: 0, w: 100, h: 100 } }))).toEqual([])
  })
  it('does not mutate its input', () => {
    const copy = { ...inside }
    editBoxes([inside], WIDE, crop)
    expect(inside).toEqual(copy)
  })
})

describe('editBoxes without a crop', () => {
  const right: Box = { id: 'r', classId: 2, conf: 0.4, x: 0.75, y: 0.5, w: 0.2, h: 0.1 }

  it('leaves boxes unchanged for brightness / contrast only (as copies)', () => {
    const out = editBoxes([right], WIDE, edit({ bright: 0.3, contrast: 1.4 }))
    expect(out).toEqual([right])
    expect(out[0]).not.toBe(right)
  })
  it('transpose -90 is 90 degrees clockwise on a square image', () => {
    const [b] = editBoxes([right], SQUARE, edit({ transpose: -90 }))
    expectBox(b, { id: 'r', classId: 2, conf: 0.4, x: 0.5, y: 0.75, w: 0.1, h: 0.2 })
  })
  it('positive transpose is counter-clockwise on screen (y down)', () => {
    const [b] = editBoxes([right], SQUARE, edit({ transpose: 90 }))
    expectBox(b, { x: 0.5, y: 0.25, w: 0.1, h: 0.2 })
  })
  it('180 degrees mirrors through the centre in both directions', () => {
    const box: Box = { id: 'q', classId: 0, x: 0.7, y: 0.2, w: 0.2, h: 0.1 }
    for (const transpose of [180, -180]) {
      const [b] = editBoxes([box], SQUARE, edit({ transpose }))
      expectBox(b, { x: 0.3, y: 0.8, w: 0.2, h: 0.1 })
    }
  })
  it('a full turn changes nothing', () => {
    expect(editBoxes([right], SQUARE, edit({ transpose: 360 }))).toEqual([right])
  })
  it('45 degrees grows a box to its rotated bounding box', () => {
    const centre: Box = { id: 'c', classId: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }
    const [b] = editBoxes([centre], SQUARE, edit({ transpose: -45 }))
    expectBox(b, { x: 0.5, y: 0.5, w: 0.2 * Math.SQRT2, h: 0.2 * Math.SQRT2 })
  })
  it('45 degrees clips the bounding box at the canvas', () => {
    // px 0..20 in the top-left corner; clockwise 45 about (50,50) puts its centre at (50, 50 - 40*sqrt2)
    const corner: Box = { id: 'k', classId: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
    const [b] = editBoxes([corner], SQUARE, edit({ transpose: -45 }))
    const bottom = (50 - 40 * Math.SQRT2 + 10 * Math.SQRT2) / 100
    expectBox(b, { x: 0.5, w: 0.2 * Math.SQRT2, y: bottom / 2, h: bottom })
  })
  it('drops a box rotated out of a non-square canvas', () => {
    // px 0..10 x 0..10 of a 200x100 image: 90 cw about (100,50) lands at y -50..-40
    const box: Box = { id: 'gone', classId: 0, x: 0.025, y: 0.05, w: 0.05, h: 0.1 }
    expect(editBoxes([box], WIDE, edit({ transpose: -90 }))).toEqual([])
  })
})

describe('applyEdits', () => {
  it('folds edits in order, each against the size before it', () => {
    const box: Box = { id: 'a', classId: 4, x: 0.125, y: 0.25, w: 0.05, h: 0.1 } // px 20..30 x 20..30
    const out = applyEdits([box], [
      { edit: edit({ crop: { x: 0, y: 0, w: 100, h: 100 } }), size: WIDE },
      { edit: edit({ transpose: -90 }), size: SQUARE }
    ])
    expect(out).toHaveLength(1)
    expectBox(out[0], { id: 'a', classId: 4, x: 0.75, y: 0.25, w: 0.1, h: 0.1 })
    expect(box.x).toBe(0.125)
  })
  it('returns copies of the boxes when there are no edits', () => {
    const box: Box = { id: 'a', classId: 0, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }
    const out = applyEdits([box], [])
    expect(out).toEqual([box])
    expect(out[0]).not.toBe(box)
  })
})
