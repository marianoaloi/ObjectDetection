/**
 * Per-image and per-class statistics over comparison rows (pure). The per-class numbers MUST match
 * compare_results.db's v_per_class view for unedited labels (recall_pct = correct / n_gt).
 */
import type { GtBox, MatchRow } from '../domain'

export interface ImageSummary {
  nGt: number
  nPred: number
  correct: number
  confused: number
  missed: number
  falsePositive: number
  /** 0..1 = correct / (nGt + falsePositive); 1 when the image has no GT box and no prediction. */
  score: number
  /** Lowest prediction confidence in the image, or null when there is no prediction. */
  minConf: number | null
  /** Distinct GT class ids present, ascending. */
  gtClasses: number[]
  /** Distinct predicted class ids present, ascending. */
  predClasses: number[]
}

export interface ClassStat {
  classId: number
  /** Images with at least one GT box of this class. */
  images: number
  /** images / total images * 100, one decimal. */
  imagesPct: number
  /** GT boxes of this class. */
  nGt: number
  correct: number
  confused: number
  missed: number
  /** Predictions of this class with no GT box. */
  falsePositive: number
  /** correct / nGt * 100, one decimal (0 when nGt = 0). */
  recallPct: number
  /** confused / nGt * 100, one decimal. */
  confusedPct: number
  /** missed / nGt * 100, one decimal. */
  missedPct: number
  /** Mean confidence of this class's 'correct' rows, 3 decimals, or null. */
  avgConfCorrect: number | null
}

export interface ConfusedPair {
  gtClassId: number
  predClassId: number
  n: number
  avgConf: number
  avgIou: number
}

export interface DatasetStats {
  totalImages: number
  /** Images with no GT box at all ("without class"). */
  noClassImages: number
  noClassPct: number
  /** One entry per class id 0..classCount-1 (also classes never seen). */
  classes: ClassStat[]
  /** 'confused' rows grouped by (gt class, predicted class), n descending. */
  pairs: ConfusedPair[]
}

export interface ImageRows {
  gt: readonly GtBox[]
  rows: readonly MatchRow[]
}

const round1 = (v: number): number => Math.round(v * 10 + 1e-9) / 10
const round3 = (v: number): number => Math.round(v * 1000 + 1e-9) / 1000
const pct = (n: number, d: number): number => (d > 0 ? round1((100 * n) / d) : 0)
const sortedIds = (ids: Set<number>): number[] => [...ids].sort((a, b) => a - b)

export function summarizeImage(rows: readonly MatchRow[]): ImageSummary {
  const count = (r: MatchRow['result']): number => rows.filter((x) => x.result === r).length
  const gtIds = new Set<number>()
  const predIds = new Set<number>()
  const confs: number[] = []
  for (const r of rows) {
    if (r.gt) gtIds.add(r.gt.classId)
    if (r.pred) {
      predIds.add(r.pred.classId)
      confs.push(r.pred.conf)
    }
  }
  const [correct, confused, missed, falsePositive] = [count('correct'), count('confused'), count('missed'), count('false_positive')]
  const nGt = correct + confused + missed
  const denom = nGt + falsePositive
  return {
    nGt,
    nPred: correct + confused + falsePositive,
    correct,
    confused,
    missed,
    falsePositive,
    score: denom === 0 ? 1 : correct / denom,
    minConf: confs.length ? Math.min(...confs) : null,
    gtClasses: sortedIds(gtIds),
    predClasses: sortedIds(predIds)
  }
}

interface ClassAcc {
  images: number
  nGt: number
  correct: number
  confused: number
  missed: number
  falsePositive: number
  confSum: number
}

function newAcc(): ClassAcc {
  return { images: 0, nGt: 0, correct: 0, confused: 0, missed: 0, falsePositive: 0, confSum: 0 }
}

function accumulate(rows: readonly MatchRow[], acc: ClassAcc[], pairMap: Map<string, ConfusedPair & { confSum: number; iouSum: number }>): void {
  for (const r of rows) {
    const g = r.gt ? acc[r.gt.classId] : undefined
    if (r.gt && g) {
      g.nGt++
      if (r.result !== 'false_positive') g[r.result]++
      if (r.result === 'correct' && r.pred) g.confSum += r.pred.conf
    } else if (r.pred && !r.gt && acc[r.pred.classId]) acc[r.pred.classId].falsePositive++
    if (r.result === 'confused' && r.gt && r.pred) addPair(pairMap, r)
  }
}

function addPair(map: Map<string, ConfusedPair & { confSum: number; iouSum: number }>, r: MatchRow): void {
  if (!r.gt || !r.pred) return
  const key = `${r.gt.classId}>${r.pred.classId}`
  const p = map.get(key) ?? { gtClassId: r.gt.classId, predClassId: r.pred.classId, n: 0, avgConf: 0, avgIou: 0, confSum: 0, iouSum: 0 }
  p.n++
  p.confSum += r.pred.conf
  p.iouSum += r.iou
  map.set(key, p)
}

export function datasetStats(images: readonly ImageRows[], classCount: number): DatasetStats {
  const acc = Array.from({ length: classCount }, newAcc)
  const pairMap = new Map<string, ConfusedPair & { confSum: number; iouSum: number }>()
  let noClassImages = 0
  for (const img of images) {
    if (img.gt.length === 0) noClassImages++
    for (const id of new Set(img.gt.map((g) => g.classId))) if (acc[id]) acc[id].images++
    accumulate(img.rows, acc, pairMap)
  }
  const total = images.length
  const classes: ClassStat[] = acc.map((a, classId) => ({
    classId,
    images: a.images,
    imagesPct: pct(a.images, total),
    nGt: a.nGt,
    correct: a.correct,
    confused: a.confused,
    missed: a.missed,
    falsePositive: a.falsePositive,
    recallPct: pct(a.correct, a.nGt),
    confusedPct: pct(a.confused, a.nGt),
    missedPct: pct(a.missed, a.nGt),
    avgConfCorrect: a.correct > 0 ? round3(a.confSum / a.correct) : null
  }))
  const pairs = [...pairMap.values()]
    .map((p) => ({ gtClassId: p.gtClassId, predClassId: p.predClassId, n: p.n, avgConf: round3(p.confSum / p.n), avgIou: round3(p.iouSum / p.n) }))
    .sort((a, b) => b.n - a.n || a.gtClassId - b.gtClassId || a.predClassId - b.predClassId)
  return { totalImages: total, noClassImages, noClassPct: pct(noClassImages, total), classes, pairs }
}
