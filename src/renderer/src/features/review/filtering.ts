/** Pure rows / filter / sort logic of the review list. */
import type { ClassGroup, ImageRecord, MatchRow } from '@shared/domain'
import { evalClassExpr, type ClassExpr } from '@shared/core/classExpr'
import { matchBoxes } from '@shared/core/match'
import { summarizeImage, type ImageSummary } from '@shared/core/stats'
import type { ReviewFilters, SortKey } from './filters'

export interface ImageRow {
  name: string
  record: ImageRecord
  rows: MatchRow[]
  summary: ImageSummary
}

interface CacheEntry {
  version: number
  iouThr: number
  row: ImageRow
}

const cache = new Map<string, CacheEntry>()

/** Match + summary of one image, memoized by name + version (+ IoU threshold). */
export function imageRow(record: ImageRecord, iouThr: number): ImageRow {
  const hit = cache.get(record.name)
  if (hit && hit.version === record.version && hit.iouThr === iouThr && hit.row.record.gt === record.gt) {
    if (hit.row.record === record) return hit.row
    hit.row = { ...hit.row, record }
    return hit.row
  }
  const rows = matchBoxes(record.gt, record.preds, iouThr)
  const row: ImageRow = { name: record.name, record, rows, summary: summarizeImage(rows) }
  cache.set(record.name, { version: record.version, iouThr, row })
  return row
}

export function clearImageRowCache(): void {
  cache.clear()
}

export function errorCount(s: ImageSummary): number {
  return s.confused + s.missed + s.falsePositive
}

function presentClasses(s: ImageSummary, source: ReviewFilters['classSource']): Set<number> {
  if (source === 'gt') return new Set(s.gtClasses)
  if (source === 'pred') return new Set(s.predClasses)
  return new Set([...s.gtClasses, ...s.predClasses])
}

function matchesResult(s: ImageSummary, result: ReviewFilters['result']): boolean {
  switch (result) {
    case 'any':
      return true
    case 'errors':
      return errorCount(s) > 0
    case 'confused':
      return s.confused > 0
    case 'missed':
      return s.missed > 0
    case 'fp':
      return s.falsePositive > 0
    case 'perfect':
      return errorCount(s) === 0
  }
}

export function matchesSplit(row: ImageRow, split: ReviewFilters['split']): boolean {
  return split === 'all' || row.record.split === split
}

export interface ExprContext {
  group: ClassExpr | null
  custom: ClassExpr | null
}

export function resolveGroup(groups: readonly ClassGroup[], name: string | null): ClassExpr | null {
  if (name === null) return null
  return groups.find((group) => group.name === name)?.ast ?? null
}

export function matchesFilters(row: ImageRow, filters: ReviewFilters, ctx: ExprContext): boolean {
  if (!matchesSplit(row, filters.split)) return false
  if (!matchesResult(row.summary, filters.result)) return false
  const present = presentClasses(row.summary, filters.classSource)
  if (filters.classId === 'none' && present.size > 0) return false
  if (typeof filters.classId === 'number' && !present.has(filters.classId)) return false
  if (ctx.group !== null && !evalClassExpr(ctx.group, present)) return false
  if (ctx.custom !== null && !evalClassExpr(ctx.custom, present)) return false
  return true
}

const NAME_COLLATOR = new Intl.Collator('en', { numeric: true })

function sortValue(row: ImageRow, sort: SortKey): number {
  const s = row.summary
  switch (sort) {
    case 'scoreAsc':
      return s.score
    case 'scoreDesc':
      return -s.score
    case 'errorsDesc':
      return -errorCount(s)
    case 'minConfAsc':
      return s.minConf ?? Number.POSITIVE_INFINITY
    case 'name':
      return 0
  }
}

export function sortRows(rows: readonly ImageRow[], sort: SortKey): ImageRow[] {
  return [...rows].sort((a, b) => {
    const diff = sortValue(a, sort) - sortValue(b, sort)
    if (diff !== 0 && !Number.isNaN(diff)) return diff
    return NAME_COLLATOR.compare(a.name, b.name)
  })
}

export function filterAndSort(
  rows: readonly ImageRow[],
  filters: ReviewFilters,
  ctx: ExprContext
): ImageRow[] {
  return sortRows(
    rows.filter((row) => matchesFilters(row, filters, ctx)),
    filters.sort
  )
}

/** `i` of the first panel and the panels to show: the current image and the following ones. */
export function visiblePanels<T>(list: readonly T[], position: number, panelCount: number): T[] {
  return list.slice(position, position + panelCount)
}

export function clampPosition(position: number, length: number): number {
  return Math.max(0, Math.min(position, length - 1))
}

export function scorePct(score: number): string {
  return `${String(Math.round(score * 100))}%`
}

export function descriptionLine(row: ImageRow | null, position: number, total: number): string {
  if (row === null) return ''
  const s = row.summary
  return (
    `${row.name}  [${row.record.split}]  ${String(position + 1)}/${String(total)}  ` +
    `score ${scorePct(s.score)}  GT ${String(s.nGt)} pred ${String(s.nPred)}  ` +
    `ok ${String(s.correct)} confused ${String(s.confused)} missed ${String(s.missed)} fp ${String(s.falsePositive)}`
  )
}
