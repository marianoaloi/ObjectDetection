/** Per-class statistics table + confused pairs. Clicking a row/pair sets the review filters. */
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { selectClassNameFn } from '../features/review/classNames'
import { selectStats } from '../features/review/selectors'
import { filtersChanged } from '../features/review/reviewSlice'
import { ClassNameCell, ClassRow, PairList, PairRow, StatsRoot, StatsTable } from './StatsPanel.styled'

/** Column header and its tooltip. */
const COLUMNS: ReadonlyArray<[string, string]> = [
  ['Key', 'Keyboard shortcut of the class in the edit dialog'],
  ['Class', 'Class name. Click a row to show only the images of that class'],
  ['Images', 'Images with at least one label box of this class'],
  ['% imgs', 'Share of all the images that contain this class'],
  ['GT', 'Ground truth: number of label boxes of this class'],
  ['Recall %', 'Label boxes the model found with the right class'],
  ['Conf %', 'Label boxes the model confused with another class'],
  ['Miss %', 'Label boxes the model did not find'],
  ['FP', 'False positives: predictions of this class where the label has no box'],
  ['Avg conf', 'Average confidence of the correct predictions (0 to 1)']
]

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
    <StatsRoot data-testid="stats-panel">
      <StatsTable size="small">
        <TableHead>
          <TableRow>
            {COLUMNS.map(([h, hint]) => (
              <TableCell key={h} title={hint}>{h}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {stats.classes.map((c) => {
            const focus = classSet.focus.includes(c.classId)
            const dim = classSet.unfocus.includes(c.classId)
            return (
              <ClassRow
                key={c.classId}
                $focus={focus}
                $dim={dim}
                hover
                selected={filters.classId === c.classId}
                onClick={() => dispatch(filtersChanged({ classId: c.classId }))}
              >
                <TableCell>{keyOf.get(c.classId)}</TableCell>
                <ClassNameCell $focus={focus}>{nameOf(c.classId)}</ClassNameCell>
                <TableCell>{c.images}</TableCell>
                <TableCell>{f1(c.imagesPct)}</TableCell>
                <TableCell>{c.nGt}</TableCell>
                <TableCell>{f1(c.recallPct)}</TableCell>
                <TableCell>{f1(c.confusedPct)}</TableCell>
                <TableCell>{f1(c.missedPct)}</TableCell>
                <TableCell>{c.falsePositive}</TableCell>
                <TableCell>{c.avgConfCorrect === null ? '-' : c.avgConfCorrect.toFixed(2)}</TableCell>
              </ClassRow>
            )
          })}
          <ClassRow
            hover
            selected={filters.classId === 'none'}
            onClick={() => dispatch(filtersChanged({ classId: 'none', classSource: 'gt' }))}
          >
            <TableCell />
            <TableCell title="Images whose label has no box. Click to show only these images">No class</TableCell>
            <TableCell>{stats.noClassImages}</TableCell>
            <TableCell>{f1(stats.noClassPct)}</TableCell>
            <TableCell colSpan={6} />
          </ClassRow>
        </TableBody>
      </StatsTable>
      <PairList>
        <Typography variant="subtitle2"
          title="Boxes where the model chose another class: label class → predicted class, number of boxes, average confidence">Confused (gt → pred, n, avg conf)</Typography>
        {stats.pairs.length === 0 && <Typography variant="caption">none</Typography>}
        {stats.pairs.map((p) => (
          <PairRow
            key={`${String(p.gtClassId)}-${String(p.predClassId)}`}
            variant="body2"
            title="Click to show the images with confused boxes of the label class"
            onClick={() =>
              dispatch(filtersChanged({ classId: p.gtClassId, classSource: 'gt', result: 'confused' }))
            }
          >
            {nameOf(p.gtClassId)} → {nameOf(p.predClassId)} · {p.n} · {p.avgConf.toFixed(2)}
          </PairRow>
        ))}
      </PairList>
    </StatsRoot>
  )
}
