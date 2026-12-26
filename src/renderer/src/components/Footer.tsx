import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Typography from '@mui/material/Typography'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { descriptionLine } from '../features/review/filtering'
import { editOpened, hideTagsToggled, showGtSet, showPredSet } from '../features/review/reviewSlice'
import { selectCurrentRow, selectFilteredRows, selectPosition } from '../features/review/selectors'
import { goNext, goPrev, moveCurrent, undoLast } from '../features/review/thunks'

// A clicked button/checkbox drops focus: a focused one would take Space/Enter away from the triage keys.
export default function Footer() {
  const dispatch = useAppDispatch()
  const { showGt, showPred, hideTags, busy } = useAppSelector((s) => s.review)
  const row = useAppSelector(selectCurrentRow)
  const total = useAppSelector(selectFilteredRows).length
  const position = useAppSelector(selectPosition)
  const has = row !== null
  const btn = (label: string, hint: string, title: string, run: () => void, disabled = !has) => (
    <Button key={label} title={title} variant="outlined" tabIndex={-1} disabled={disabled}
      onClick={(e) => { e.currentTarget.blur(); run() }}>
      {label}&nbsp;<Typography component="span" variant="caption" color="text.secondary">{hint}</Typography>
    </Button>
  )
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {btn('OK → train', 'A/←', 'The image is good: move it and its label to the train folder', () => void dispatch(moveCurrent('train')))}
        {btn('Test', 'D', 'Move the image and its label to the test folder', () => void dispatch(moveCurrent('test')))}
        {btn('Validation', 'V', 'Move the image and its label to the validation folder', () => void dispatch(moveCurrent('validation')))}
        {btn('R', 'F/→', 'Reinforce: move the image and its label to the R folder', () => void dispatch(moveCurrent('R')))}
        {btn('Skip', 'Space/↓', 'Go to the next image without moving this one', () => dispatch(goNext()))}
        {btn('Back', '↑', 'Go back to the previous image in the list', () => dispatch(goPrev()))}
        {btn('Undo', 'Ctrl+Z', 'Undo the last change on disk: a move, a label save or an image edit', () => void dispatch(undoLast()), false)}
        {btn('Edit', 'Shift+click', 'Open the editor to fix the label boxes or crop and adjust the image', () => dispatch(editOpened()))}
        <FormControlLabel title="Show the ground truth: the boxes saved in the label file (solid lines)" label="GT" control={<Checkbox checked={showGt} onChange={(e) => { e.target.blur(); dispatch(showGtSet(e.target.checked)) }} />} />
        <FormControlLabel title="Show the predictions: the boxes found by the model (dashed lines)" label="Pred" control={<Checkbox checked={showPred} onChange={(e) => { e.target.blur(); dispatch(showPredSet(e.target.checked)) }} />} />
        <FormControlLabel title="Hide the class names written on the boxes" label="Hide tags (H)" control={<Checkbox checked={hideTags} onChange={(e) => { e.target.blur(); dispatch(hideTagsToggled()) }} />} />
        {busy > 0 && <Typography variant="caption">saving…</Typography>}
      </Box>
      <Typography data-testid="description"
        title="File name, folder, position in the list, score, number of label (GT) and predicted boxes, and the comparison results"
        sx={{ fontFamily: 'monospace' }}>
        {descriptionLine(row, position, total)}
      </Typography>
    </Box>
  )
}
