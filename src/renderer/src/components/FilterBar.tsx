import Box from '@mui/material/Box'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { SPLITS, SPLIT_LABELS, type Split } from '@shared/domain'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import {
  RESULT_OPTIONS,
  SORT_OPTIONS,
  type ClassSource,
  type ResultFilter,
  type SortKey
} from '../features/review/filters'
import { filtersChanged } from '../features/review/reviewSlice'
import { selectCustomExpr, selectFilteredRows, selectImageRows } from '../features/review/selectors'

/**
 * After a pick, focus must not go back to the select: a focused select swallows the triage keys
 * (A/F/D, Space...), so the review would ignore the first keys after changing a filter.
 */
const NO_FOCUS_BACK = { select: { MenuProps: { disableRestoreFocus: true } } } as const

export default function FilterBar() {
  const dispatch = useAppDispatch()
  const filters = useAppSelector((s) => s.review.filters)
  const classSet = useAppSelector((s) => s.dataset.classSet)
  const custom = useAppSelector(selectCustomExpr)
  const shown = useAppSelector(selectFilteredRows).length
  const total = useAppSelector(selectImageRows).length
  const set = (patch: Parameters<typeof filtersChanged>[0]): void => {
    dispatch(filtersChanged(patch))
  }
  const classValue = filters.classId === null ? 'all' : String(filters.classId)

  return (
    <Box data-testid="filter-bar" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
      <TextField select slotProps={NO_FOCUS_BACK} label="Split" value={filters.split} sx={{ minWidth: 120 }}
        onChange={(e) => set({ split: e.target.value as Split | 'all' })}>
        <MenuItem value="all">All</MenuItem>
        {SPLITS.map((s) => <MenuItem key={s} value={s}>{SPLIT_LABELS[s]}</MenuItem>)}
      </TextField>
      <TextField select slotProps={NO_FOCUS_BACK} label="Class" value={classValue} sx={{ minWidth: 120 }}
        onChange={(e) => {
          const v = e.target.value
          set({ classId: v === 'all' ? null : v === 'none' ? 'none' : Number(v) })
        }}>
        <MenuItem value="all">All classes</MenuItem>
        <MenuItem value="none">No class</MenuItem>
        {(classSet?.classes ?? []).map((c) => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}
      </TextField>
      <TextField select slotProps={NO_FOCUS_BACK} label="Source" value={filters.classSource} sx={{ minWidth: 90 }}
        onChange={(e) => set({ classSource: e.target.value as ClassSource })}>
        <MenuItem value="gt">GT</MenuItem>
        <MenuItem value="pred">Prediction</MenuItem>
        <MenuItem value="either">Either</MenuItem>
      </TextField>
      <TextField select slotProps={NO_FOCUS_BACK} label="Group" value={filters.group ?? ''} sx={{ minWidth: 120 }}
        onChange={(e) => set({ group: e.target.value === '' ? null : e.target.value })}>
        <MenuItem value="">None</MenuItem>
        {(classSet?.groups ?? []).map((g) => <MenuItem key={g.name} value={g.name}>{g.name}</MenuItem>)}
      </TextField>
      <TextField label="Expression" placeholder="6 || 7 && !1" value={filters.customExpr}
        error={custom.error !== null} helperText={custom.error ?? undefined} sx={{ width: 170 }}
        onChange={(e) => set({ customExpr: e.target.value })}
        onKeyDown={(e) => {
          // Enter/Esc leaves the box so the triage keys work again
          if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur()
        }} />
      <TextField select slotProps={NO_FOCUS_BACK} label="Result" value={filters.result} sx={{ minWidth: 130 }}
        onChange={(e) => set({ result: e.target.value as ResultFilter })}>
        {RESULT_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
      <TextField select slotProps={NO_FOCUS_BACK} label="Sort" value={filters.sort} sx={{ minWidth: 150 }}
        onChange={(e) => set({ sort: e.target.value as SortKey })}>
        {SORT_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
      <Typography sx={{ alignSelf: 'center' }} data-testid="filter-count">
        {shown} of {total} images
      </Typography>
    </Box>
  )
}
