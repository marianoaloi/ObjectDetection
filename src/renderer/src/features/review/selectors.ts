import { createSelector } from '@reduxjs/toolkit'
import { parseClassExpr, type ClassExpr } from '@shared/core/classExpr'
import { datasetStats, type DatasetStats } from '@shared/core/stats'
import type { RootState } from '../../store/store'
import {
  clampPosition,
  filterAndSort,
  imageRow,
  matchesSplit,
  resolveGroup,
  visiblePanels,
  type ExprContext,
  type ImageRow
} from './filtering'

const selectDataset = (state: RootState) => state.dataset
const selectReview = (state: RootState) => state.review
export const selectFilters = (state: RootState) => state.review.filters

export const selectClassCount = (state: RootState): number =>
  state.dataset.classSet?.classes.length ?? 0

/** One row (matches + summary) per image, in DB order. Memoized per name + version. */
export const selectImageRows = createSelector(
  [(state: RootState) => state.dataset.records, (state: RootState) => state.dataset.order,
   (state: RootState) => state.dataset.iouThr],
  (records, order, iouThr): ImageRow[] =>
    order.flatMap((name) => {
      const record = records[name]
      return record === undefined ? [] : [imageRow(record, iouThr)]
    })
)

export interface CustomExprState {
  ast: ClassExpr | null
  error: string | null
}

/** Parsed custom expression: empty text = no filter; invalid = error shown, filter ignored. */
export const selectCustomExpr = createSelector(
  [(state: RootState) => state.review.filters.customExpr, selectClassCount],
  (text, classCount): CustomExprState => {
    if (text.trim() === '') return { ast: null, error: null }
    const result = parseClassExpr(text, classCount)
    return result.ok ? { ast: result.ast, error: null } : { ast: null, error: result.error }
  }
)

const selectExprContext = createSelector(
  [(state: RootState) => state.dataset.classSet, (state: RootState) => state.review.filters.group,
   selectCustomExpr],
  (classSet, group, custom): ExprContext => ({
    group: resolveGroup(classSet?.groups ?? [], group),
    custom: custom.ast
  })
)

/** Images of the current split filter only: the population the statistics describe. */
export const selectSplitRows = createSelector(
  [selectImageRows, (state: RootState) => state.review.filters.split],
  (rows, split) => rows.filter((row) => matchesSplit(row, split))
)

export const selectStats = createSelector(
  [selectSplitRows, selectClassCount],
  (rows, classCount): DatasetStats =>
    datasetStats(
      rows.map((row) => ({ gt: row.record.gt, rows: row.rows })),
      classCount
    )
)

export const selectFilteredRows = createSelector(
  [selectImageRows, selectFilters, selectExprContext],
  (rows, filters, ctx) => filterAndSort(rows, filters, ctx)
)

export const selectPosition = (state: RootState): number =>
  clampPosition(state.review.position, selectFilteredRows(state).length)

export const selectCurrentRow = (state: RootState): ImageRow | null =>
  selectFilteredRows(state)[selectPosition(state)] ?? null

export const selectVisibleRows = createSelector(
  [selectFilteredRows, selectPosition, (state: RootState) => state.review.panelCount],
  (rows, position, count) => visiblePanels(rows, position, count)
)

export const selectActiveRow = (state: RootState): ImageRow | null => {
  const rows = selectFilteredRows(state)
  return rows[selectPosition(state) + selectReview(state).activePanel] ?? selectCurrentRow(state)
}

export const selectHasDataset = (state: RootState): boolean => selectDataset(state).root !== null
