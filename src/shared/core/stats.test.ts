import { describe, expect, it } from 'vitest'
import type { GtBox, MatchRow, PredBox } from '../domain'
import { datasetStats, summarizeImage, type ImageRows } from './stats'

const g = (classId: number): GtBox => ({ id: `g${classId}`, classId, x: 0.5, y: 0.5, w: 0.1, h: 0.1 })
const p = (classId: number, conf: number): PredBox => ({ id: `p${classId}`, classId, conf, x: 0.5, y: 0.5, w: 0.1, h: 0.1 })
const correct = (c: number, conf: number): MatchRow => ({ result: 'correct', gt: g(c), pred: p(c, conf), iou: 0.9 })
const confused = (a: number, b: number, conf: number, iou = 0.6): MatchRow => ({ result: 'confused', gt: g(a), pred: p(b, conf), iou })
const missed = (c: number): MatchRow => ({ result: 'missed', gt: g(c), pred: null, iou: 0 })
const fp = (c: number, conf: number): MatchRow => ({ result: 'false_positive', gt: null, pred: p(c, conf), iou: 0 })
const img = (rows: MatchRow[]): ImageRows => ({ gt: rows.flatMap((r) => (r.gt ? [r.gt] : [])), rows })

describe('summarizeImage', () => {
  it('is a perfect score for an empty image', () => {
    expect(summarizeImage([])).toEqual({
      nGt: 0, nPred: 0, correct: 0, confused: 0, missed: 0, falsePositive: 0, score: 1, minConf: null, gtClasses: [], predClasses: []
    })
  })
  it('counts rows, classes and the minimum confidence', () => {
    const s = summarizeImage([correct(3, 0.8), confused(1, 3, 0.4), missed(1), fp(0, 0.6)])
    expect(s).toMatchObject({ nGt: 3, nPred: 3, correct: 1, confused: 1, missed: 1, falsePositive: 1, minConf: 0.4 })
    expect(s.gtClasses).toEqual([1, 3])
    expect(s.predClasses).toEqual([0, 3])
    expect(s.score).toBeCloseTo(1 / 4, 12)
  })
  it('scores only false positives as 0', () => {
    expect(summarizeImage([fp(0, 0.5)]).score).toBe(0)
  })
})

describe('datasetStats', () => {
  it('handles no images and keeps every class entry', () => {
    const s = datasetStats([], 3)
    expect(s.totalImages).toBe(0)
    expect(s.noClassPct).toBe(0)
    expect(s.classes).toHaveLength(3)
    expect(s.classes[0]).toMatchObject({ nGt: 0, recallPct: 0, avgConfCorrect: null, imagesPct: 0 })
    expect(s.pairs).toEqual([])
  })
  it('computes per-class numbers and percentages', () => {
    const images = [
      img([correct(0, 0.9), correct(0, 0.8), confused(0, 1, 0.5), missed(0)]),
      img([confused(1, 0, 0.7, 0.5), fp(1, 0.3)]),
      img([])
    ]
    const s = datasetStats(images, 2)
    expect(s.totalImages).toBe(3)
    expect(s.noClassImages).toBe(1)
    expect(s.noClassPct).toBe(33.3)
    expect(s.classes[0]).toMatchObject({ images: 1, imagesPct: 33.3, nGt: 4, correct: 2, confused: 1, missed: 1, falsePositive: 0, recallPct: 50, confusedPct: 25, missedPct: 25, avgConfCorrect: 0.85 })
    expect(s.classes[1]).toMatchObject({ images: 1, nGt: 1, confused: 1, recallPct: 0, falsePositive: 1, avgConfCorrect: null })
  })
  it('groups confused pairs, n descending with a stable tie order', () => {
    const s = datasetStats(
      [img([confused(2, 1, 0.4, 0.6), confused(2, 1, 0.6, 0.8), confused(0, 1, 0.5, 0.5), confused(1, 0, 0.5, 0.5)])],
      3
    )
    expect(s.pairs).toEqual([
      { gtClassId: 2, predClassId: 1, n: 2, avgConf: 0.5, avgIou: 0.7 },
      { gtClassId: 0, predClassId: 1, n: 1, avgConf: 0.5, avgIou: 0.5 },
      { gtClassId: 1, predClassId: 0, n: 1, avgConf: 0.5, avgIou: 0.5 }
    ])
  })
  it('ignores class ids outside the class count', () => {
    const s = datasetStats([img([correct(9, 0.5)])], 2)
    expect(s.classes.map((c) => c.nGt)).toEqual([0, 0])
  })
})
