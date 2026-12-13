/** Filter model of the review screen and the sanitizer for restored (untrusted) session data. */
import type { Split } from '@shared/domain'
import { SPLITS } from '@shared/domain'

export type ClassSource = 'gt' | 'pred' | 'either'
export type ResultFilter = 'any' | 'errors' | 'confused' | 'missed' | 'fp' | 'perfect'
export type SortKey = 'name' | 'scoreAsc' | 'scoreDesc' | 'errorsDesc' | 'minConfAsc'

export interface ReviewFilters {
  split: Split | 'all'
  /** A class id, 'none' (image has no class in the chosen source) or null (no class filter). */
  classId: number | 'none' | null
  classSource: ClassSource
  /** Name of a .maloi group, or null. */
  group: string | null
  /** Free expression such as "6 || 7"; invalid text is reported and ignored. */
  customExpr: string
  result: ResultFilter
  sort: SortKey
}

export const DEFAULT_FILTERS: ReviewFilters = {
  split: 'pending',
  classId: null,
  classSource: 'gt',
  group: null,
  customExpr: '',
  result: 'any',
  sort: 'name'
}

export const RESULT_OPTIONS: ReadonlyArray<{ value: ResultFilter; label: string }> = [
  { value: 'any', label: 'Any result' },
  { value: 'errors', label: 'With errors' },
  { value: 'confused', label: 'Confused' },
  { value: 'missed', label: 'Missed' },
  { value: 'fp', label: 'False positives' },
  { value: 'perfect', label: 'Perfect' }
]

export const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'name', label: 'Name' },
  { value: 'scoreAsc', label: 'Score (worst first)' },
  { value: 'scoreDesc', label: 'Score (best first)' },
  { value: 'errorsDesc', label: 'Most errors' },
  { value: 'minConfAsc', label: 'Lowest confidence' }
]

const RESULTS = RESULT_OPTIONS.map((option) => option.value)
const SORTS = SORT_OPTIONS.map((option) => option.value)
const SOURCES: readonly ClassSource[] = ['gt', 'pred', 'either']

function pick<T>(list: readonly T[], value: unknown, fallback: T): T {
  return list.includes(value as T) ? (value as T) : fallback
}

/** Rebuilds filters from stored JSON, falling back to defaults field by field. */
export function sanitizeFilters(raw: unknown): ReviewFilters {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_FILTERS }
  const r = raw as Record<string, unknown>
  const classId =
    r.classId === 'none' || (typeof r.classId === 'number' && Number.isInteger(r.classId))
      ? (r.classId as number | 'none')
      : null
  return {
    split: r.split === 'all' ? 'all' : pick<Split>(SPLITS, r.split, 'pending'),
    classId,
    classSource: pick(SOURCES, r.classSource, DEFAULT_FILTERS.classSource),
    group: typeof r.group === 'string' ? r.group : null,
    customExpr: typeof r.customExpr === 'string' ? r.customExpr : '',
    result: pick(RESULTS, r.result, DEFAULT_FILTERS.result),
    sort: pick(SORTS, r.sort, DEFAULT_FILTERS.sort)
  }
}
