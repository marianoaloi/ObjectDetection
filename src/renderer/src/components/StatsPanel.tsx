/** Per-class statistics table + confused pairs. Clicking a row/pair sets the review filters. */
import Box from '@mui/material/Box'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { selectClassNameFn } from '../features/review/classNames'
import { selectStats } from '../features/review/selectors'
import { filtersChanged } from '../features/review/reviewSlice'

const f1 = (n: number): string => n.toFixed(1)

export default function StatsPanel() {
  const dispatch = useAppDispatch()
  const stats = useAppSelector(selectStats)
  const classSet = useAppSelector((s) => s.dataset.classSet)
  const filters = useAppSelector((s) => s.review.filters)
  const nameOf = useAppSelector(selectClassNameFn)
  if (classSet === null) return null
  const keyOf = new Map(classSet.classes.map((c) => [c.id, c.key ?? '']))

  return (
    <Box data-testid="stats-panel" sx={{ display: 'flex', gap: 2, overflow: 'auto', maxHeight: 230 }}>
      <Table size="small" sx={{ width: 'auto', '& td, & th': { py: 0.25, px: 1 } }}>
        <TableHead>
          <TableRow>
            {['Key', 'Class', 'Images', '% imgs', 'GT', 'Recall %', 'Conf %', 'Miss %', 'FP', 'Avg conf'].map((h) => (
              <TableCell key={h}>{h}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {stats.classes.map((c) => {
            const focus = classSet.focus.includes(c.classId)
            const dim = classSet.unfocus.includes(c.classId)
            return (
              <TableRow
                key={c.classId}
                hover
                selected={filters.classId === c.classId}
                onClick={() => dispatch(filtersChanged({ classId: c.classId }))}
                sx={{ cursor: 'pointer', opacity: dim ? 0.45 : 1, ...(focus ? { fontWeight: 700, bgcolor: 'rgba(108,182,255,0.08)' } : {}) }}
              >
                <TableCell>{keyOf.get(c.classId)}</TableCell>
                <TableCell sx={{ fontWeight: focus ? 700 : 400 }}>{nameOf(c.classId)}</TableCell>
                <TableCell>{c.images}</TableCell>
                <TableCell>{f1(c.imagesPct)}</TableCell>
                <TableCell>{c.nGt}</TableCell>
                <TableCell>{f1(c.recallPct)}</TableCell>
                <TableCell>{f1(c.confusedPct)}</TableCell>
                <TableCell>{f1(c.missedPct)}</TableCell>
                <TableCell>{c.falsePositive}</TableCell>
                <TableCell>{c.avgConfCorrect === null ? '-' : c.avgConfCorrect.toFixed(2)}</TableCell>
              </TableRow>
            )
          })}
          <TableRow
            hover
            selected={filters.classId === 'none'}
            onClick={() => dispatch(filtersChanged({ classId: 'none', classSource: 'gt' }))}
            sx={{ cursor: 'pointer' }}
          >
            <TableCell />
            <TableCell>No class</TableCell>
            <TableCell>{stats.noClassImages}</TableCell>
            <TableCell>{f1(stats.noClassPct)}</TableCell>
            <TableCell colSpan={6} />
          </TableRow>
        </TableBody>
      </Table>
      <Box sx={{ minWidth: 190 }}>
        <Typography variant="subtitle2">Confused (gt → pred, n, avg conf)</Typography>
        {stats.pairs.length === 0 && <Typography variant="caption">none</Typography>}
        {stats.pairs.map((p) => (
          <Typography
            key={`${String(p.gtClassId)}-${String(p.predClassId)}`}
            variant="body2"
            sx={{ cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
            onClick={() =>
              dispatch(filtersChanged({ classId: p.gtClassId, classSource: 'gt', result: 'confused' }))
            }
          >
            {nameOf(p.gtClassId)} → {nameOf(p.predClassId)} · {p.n} · {p.avgConf.toFixed(2)}
          </Typography>
        ))}
      </Box>
    </Box>
  )
}
