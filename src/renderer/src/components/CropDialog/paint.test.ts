import { describe, expect, it } from 'vitest'
import { displayedToSourcePoint, EMPTY_PAINT, movePaint, pressPaint, releasePaint, undoPaint } from './paint'

const WIDE = { width: 200, height: 100 }

describe('displayedToSourcePoint', () => {
  it.each([
    [0, { x: 20, y: 30 }, { x: 20, y: 30 }],
    [90, { x: 100, y: 10 }, { x: 60, y: 50 }],
    [180, { x: 200, y: 100 }, { x: 0, y: 0 }],
    [-90, { x: 100, y: 90 }, { x: 60, y: 50 }],
    [45, { x: 100, y: 50 }, { x: 100, y: 50 }]
  ])('rotation %i', (deg, shown, expected) => {
    const p = displayedToSourcePoint(shown, WIDE, deg)
    expect(p.x).toBeCloseTo(expected.x, 6)
    expect(p.y).toBeCloseTo(expected.y, 6)
  })
})

describe('strokes', () => {
  it('press starts one, move extends it past the minimum step, release ends it', () => {
    let m = pressPaint(EMPTY_PAINT, { x: 10, y: 10 }, 8)
    m = movePaint(m, { x: 10.5, y: 10 }, 1)
    expect(m.strokes).toEqual([{ size: 8, points: [10, 10] }])
    m = releasePaint(movePaint(m, { x: 20.04, y: 10 }, 1))
    expect(m.strokes).toEqual([{ size: 8, points: [10, 10, 20, 10] }])
    expect(movePaint(m, { x: 50, y: 50 }, 1)).toBe(m)
  })

  it('undo removes the last stroke only', () => {
    const one = releasePaint(pressPaint(EMPTY_PAINT, { x: 1, y: 1 }, 4))
    const two = releasePaint(pressPaint(one, { x: 9, y: 9 }, 6))
    expect(undoPaint(two)).toEqual(one)
    expect(undoPaint(EMPTY_PAINT)).toEqual(EMPTY_PAINT)
  })
})
