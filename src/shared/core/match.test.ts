import { describe, expect, it } from 'vitest'
import type { GtBox, PredBox } from '../domain'
import { iou, matchBoxes } from './match'

const gt = (id: string, classId: number, x: number, y: number, w: number, h: number): GtBox => ({ id, classId, x, y, w, h })
const pr = (id: string, classId: number, x: number, y: number, w: number, h: number, conf = 0.9): PredBox => ({ id, classId, conf, x, y, w, h })

describe('iou', () => {
  it('is 1 for identical boxes and 0 for disjoint ones', () => {
    const a = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 }
    expect(iou(a, a)).toBeCloseTo(1, 12)
    expect(iou(a, { x: 0.9, y: 0.9, w: 0.1, h: 0.1 })).toBe(0)
  })
  it('computes a half-overlap', () => {
    const a = { x: 0.25, y: 0.5, w: 0.5, h: 0.5 }
    const b = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    expect(iou(a, b)).toBeCloseTo(1 / 3, 12)
  })
  it('is 0 when the union is not positive', () => {
    const z = { x: 0.5, y: 0.5, w: 0, h: 0 }
    expect(iou(z, z)).toBe(0)
  })
})

describe('matchBoxes', () => {
  it('returns [] for no boxes', () => {
    expect(matchBoxes([], [], 0.5)).toEqual([])
  })
  it('reports only missed rows without predictions, only false positives without GT', () => {
    const g = gt('g', 1, 0.5, 0.5, 0.2, 0.2)
    const p = pr('p', 1, 0.5, 0.5, 0.2, 0.2)
    expect(matchBoxes([g], [], 0.5)).toEqual([{ result: 'missed', gt: g, pred: null, iou: 0 }])
    expect(matchBoxes([], [p], 0.5)).toEqual([{ result: 'false_positive', gt: null, pred: p, iou: 0 }])
  })
  it('marks same class correct and another class confused', () => {
    const rows = matchBoxes(
      [gt('a', 1, 0.2, 0.2, 0.1, 0.1), gt('b', 2, 0.7, 0.7, 0.1, 0.1)],
      [pr('p', 1, 0.2, 0.2, 0.1, 0.1), pr('q', 3, 0.7, 0.7, 0.1, 0.1)],
      0.5
    )
    expect(rows.map((r) => r.result).sort()).toEqual(['confused', 'correct'])
  })
  it('uses the IoU threshold inclusively', () => {
    const g = gt('g', 0, 0.25, 0.5, 0.5, 0.5)
    const p = pr('p', 0, 0.5, 0.5, 0.5, 0.5)
    const v = iou(g, p)
    expect(matchBoxes([g], [p], v)[0].result).toBe('correct')
    expect(matchBoxes([g], [p], v + 1e-9).map((r) => r.result)).toEqual(['missed', 'false_positive'])
  })
  it('matches the highest IoU pair first (greedy, class-agnostic)', () => {
    const g = gt('g', 0, 0.5, 0.5, 0.4, 0.4)
    const near = pr('near', 5, 0.5, 0.5, 0.4, 0.4)
    const far = pr('far', 0, 0.55, 0.5, 0.4, 0.4)
    const rows = matchBoxes([g], [far, near], 0.5)
    expect(rows[0]).toMatchObject({ result: 'confused', pred: near })
    expect(rows[1]).toMatchObject({ result: 'false_positive', pred: far })
  })
  it('breaks IoU ties with the higher gt index, then the higher pred index first', () => {
    const g0 = gt('g0', 0, 0.5, 0.5, 0.2, 0.2)
    const g1 = gt('g1', 0, 0.5, 0.5, 0.2, 0.2)
    const p0 = pr('p0', 0, 0.5, 0.5, 0.2, 0.2)
    const p1 = pr('p1', 0, 0.5, 0.5, 0.2, 0.2)
    const rows = matchBoxes([g0, g1], [p0, p1], 0.5)
    expect(rows.map((r) => [r.gt?.id, r.pred?.id])).toEqual([
      ['g1', 'p1'],
      ['g0', 'p0']
    ])
  })
  it('orders rows: matches, then missed in GT order, then false positives in pred order', () => {
    const g0 = gt('g0', 0, 0.1, 0.1, 0.1, 0.1)
    const g1 = gt('g1', 0, 0.9, 0.9, 0.1, 0.1)
    const g2 = gt('g2', 0, 0.5, 0.5, 0.1, 0.1)
    const f0 = pr('f0', 0, 0.1, 0.9, 0.05, 0.05)
    const m = pr('m', 0, 0.5, 0.5, 0.1, 0.1)
    const f1 = pr('f1', 0, 0.9, 0.1, 0.05, 0.05)
    const rows = matchBoxes([g0, g1, g2], [f0, m, f1], 0.5)
    expect(rows.map((r) => `${r.result}:${r.gt?.id ?? '-'}:${r.pred?.id ?? '-'}`)).toEqual([
      'correct:g2:m',
      'missed:g0:-',
      'missed:g1:-',
      'false_positive:-:f0',
      'false_positive:-:f1'
    ])
  })
  it('does not reuse a prediction for two GT boxes', () => {
    const rows = matchBoxes([gt('a', 0, 0.5, 0.5, 0.2, 0.2), gt('b', 0, 0.5, 0.5, 0.2, 0.2)], [pr('p', 0, 0.5, 0.5, 0.2, 0.2)], 0.5)
    expect(rows.map((r) => r.result)).toEqual(['correct', 'missed'])
  })
})
