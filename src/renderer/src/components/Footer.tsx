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
  const btn = (label: string, hint: string, run: () => void, disabled = !has) => (
    <Button key={label} variant="outlined" tabIndex={-1} disabled={disabled}
      onClick={(e) => { e.currentTarget.blur(); run() }}>
      {label}&nbsp;<Typography component="span" variant="caption" color="text.secondary">{hint}</Typography>
    </Button>
  )
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {btn('OK → train', 'A/←', () => void dispatch(moveCurrent('train')))}
        {btn('R', 'F/→', () => void dispatch(moveCurrent('R')))}
        {btn('Test', 'D', () => void dispatch(moveCurrent('test')))}
        {btn('Validation', 'V', () => void dispatch(moveCurrent('validation')))}
        {btn('Skip', 'Space/↓', () => dispatch(goNext()))}
        {btn('Back', '↑', () => dispatch(goPrev()))}
        {btn('Undo', 'Ctrl+Z', () => void dispatch(undoLast()), false)}
        {btn('Edit', 'Shift+click', () => dispatch(editOpened()))}
        <FormControlLabel label="GT" control={<Checkbox checked={showGt} onChange={(e) => { e.target.blur(); dispatch(showGtSet(e.target.checked)) }} />} />
        <FormControlLabel label="Pred" control={<Checkbox checked={showPred} onChange={(e) => { e.target.blur(); dispatch(showPredSet(e.target.checked)) }} />} />
        <FormControlLabel label="Hide tags (H)" control={<Checkbox checked={hideTags} onChange={(e) => { e.target.blur(); dispatch(hideTagsToggled()) }} />} />
        {busy > 0 && <Typography variant="caption">saving…</Typography>}
      </Box>
      <Typography data-testid="description" sx={{ fontFamily: 'monospace' }}>
        {descriptionLine(row, position, total)}
      </Typography>
    </Box>
  )
}
