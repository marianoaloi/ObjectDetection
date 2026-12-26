import Typography from '@mui/material/Typography'
import { useAppSelector } from '../store/hooks'
import { HeaderRoot, Legend, LegendItem, LegendSwatch, RunInfo } from './Header.styled'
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
    <HeaderRoot>
      <MainMenu onCreateDatabase={onCreateDatabase} />
      <Typography variant="h6">Object Detection</Typography>
      {run !== undefined && (
        <RunInfo data-testid="run-info"
          title="Model weights of this test run · minimum confidence of a prediction · minimum overlap (IoU) for a prediction to match a label box">
          {run.weights} · conf ≥ {run.conf} · IoU ≥ {run.iouThr}
        </RunInfo>
      )}
      <Legend>
        {LEGEND.map(([label, color, dashed, hint]) => (
          <LegendItem key={label} title={hint}>
            <LegendSwatch $color={color} $dashed={dashed} />
            <Typography variant="caption">{label}</Typography>
          </LegendItem>
        ))}
      </Legend>
    </HeaderRoot>
  )
}
