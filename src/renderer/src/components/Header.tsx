import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Typography from '@mui/material/Typography'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { statsToggled } from '../features/review/reviewSlice'
import { chooseClassFile, chooseDataset } from '../features/review/thunks'
import { RESULT_COLORS } from './shapes'

const LEGEND: ReadonlyArray<[string, string, boolean]> = [
  ['GT correct', RESULT_COLORS.correct, false],
  ['GT confused (gt→pred)', RESULT_COLORS.confused, false],
  ['GT missed', RESULT_COLORS.missed, false],
  ['Prediction (dashed)', '#bbbbbb', true],
  ['False positive', RESULT_COLORS.false_positive, true]
]

export default function Header() {
  const dispatch = useAppDispatch()
  const { runs, runId, root } = useAppSelector((s) => s.dataset)
  const hasClasses = useAppSelector((s) => s.dataset.classSet !== null)
  const showStats = useAppSelector((s) => s.review.showStats)
  const run = runs.find((r) => r.id === runId)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <Typography variant="h6">Object Detection</Typography>
      <Button variant="contained" onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseDataset()) }}>Open Dataset</Button>
      <Button variant="outlined" disabled={root === null} onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseClassFile('maloi')) }}>
        Load .maloi
      </Button>
      <Button variant="outlined" disabled={root === null} onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseClassFile('config')) }}>
        Load Config
      </Button>
      {hasClasses && (
        <Button
          variant="text"
          startIcon={showStats ? <ExpandLess /> : <ExpandMore />}
          onClick={(e) => { e.currentTarget.blur(); dispatch(statsToggled()) }}
        >
          {showStats ? 'Hide analysis' : 'Show analysis'}
        </Button>
      )}
      {run !== undefined && (
        <Typography data-testid="run-info" sx={{ fontFamily: 'monospace' }}>
          {run.weights} · conf ≥ {run.conf} · IoU ≥ {run.iouThr}
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1.5, ml: 'auto' }}>
        {LEGEND.map(([label, color, dashed]) => (
          <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box sx={{ width: 14, height: 10, border: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
            <Typography variant="caption">{label}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  )
}
