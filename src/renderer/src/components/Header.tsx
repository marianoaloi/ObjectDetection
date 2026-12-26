import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Typography from '@mui/material/Typography'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { statsToggled } from '../features/review/reviewSlice'
import { chooseClassFile, chooseDataset } from '../features/review/thunks'
import { RESULT_COLORS } from './shapes'

/** Label, colour, dashed, tooltip. */
const LEGEND: ReadonlyArray<[string, string, boolean, string]> = [
  ['GT correct', RESULT_COLORS.correct, false, 'Ground truth (label) box that the model found with the right class'],
  ['GT confused (gt→pred)', RESULT_COLORS.confused, false, 'Label box that the model found, but with another class: label class → predicted class'],
  ['GT missed', RESULT_COLORS.missed, false, 'Label box that the model did not find'],
  ['Prediction (dashed)', '#bbbbbb', true, 'Dashed boxes come from the model; their colour shows the result'],
  ['False positive', RESULT_COLORS.false_positive, true, 'Box predicted by the model where the label has none']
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
      <Button variant="contained" title="Choose the dataset folder: the one with compare_results.db, images and labels"
        onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseDataset()) }}>Open Dataset</Button>
      <Button variant="outlined" title="Load the class names, groups and focus classes from a .maloi file (open a dataset first)"
        disabled={root === null} onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseClassFile('maloi')) }}>
        Load .maloi
      </Button>
      <Button variant="outlined" title="Load the keyboard shortcut of each class from a config.config file (open a dataset first)"
        disabled={root === null} onClick={(e) => { e.currentTarget.blur(); void dispatch(chooseClassFile('config')) }}>
        Load Config
      </Button>
      {hasClasses && (
        <Button
          variant="text"
          title="Show or hide the per-class statistics and the confused pairs"
          startIcon={showStats ? <ExpandLess /> : <ExpandMore />}
          onClick={(e) => { e.currentTarget.blur(); dispatch(statsToggled()) }}
        >
          {showStats ? 'Hide analysis' : 'Show analysis'}
        </Button>
      )}
      {run !== undefined && (
        <Typography data-testid="run-info"
          title="Model weights of this test run · minimum confidence of a prediction · minimum overlap (IoU) for a prediction to match a label box"
          sx={{ fontFamily: 'monospace' }}>
          {run.weights} · conf ≥ {run.conf} · IoU ≥ {run.iouThr}
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1.5, ml: 'auto' }}>
        {LEGEND.map(([label, color, dashed, hint]) => (
          <Box key={label} title={hint} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box sx={{ width: 14, height: 10, border: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
            <Typography variant="caption">{label}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  )
}
