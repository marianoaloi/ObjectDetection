import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { useAppSelector } from '../store/hooks'
import MainMenu from './MainMenu'
import { RESULT_COLORS } from './shapes'

/** Label, colour, dashed, tooltip. */
const LEGEND: ReadonlyArray<[string, string, boolean, string]> = [
  ['GT correct', RESULT_COLORS.correct, false, 'Ground truth (label) box that the model found with the right class'],
  ['GT confused (gt→pred)', RESULT_COLORS.confused, false, 'Label box that the model found, but with another class: label class → predicted class'],
  ['GT missed', RESULT_COLORS.missed, false, 'Label box that the model did not find'],
  ['Prediction (dashed)', '#bbbbbb', true, 'Dashed boxes come from the model; their colour shows the result'],
  ['False positive', RESULT_COLORS.false_positive, true, 'Box predicted by the model where the label has none']
]

export default function Header({ onCreateDatabase }: { onCreateDatabase: () => void }) {
  const { runs, runId } = useAppSelector((s) => s.dataset)
  const run = runs.find((r) => r.id === runId)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <MainMenu onCreateDatabase={onCreateDatabase} />
      <Typography variant="h6">Object Detection</Typography>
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
