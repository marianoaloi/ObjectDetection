/** Styles of EditDialog. */
import { styled } from '@mui/material/styles'
import Alert from '@mui/material/Alert'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'

export const DialogLayout = styled('div')(({ theme }) => `
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: ${theme.spacing(1)};
    gap: ${theme.spacing(1)};
`)

export const TitleBar = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
`)

export const Title = styled(Typography)`
    flex: 1;
`

export const KeyWarning = styled(Alert)`
    padding-top: 0;
    padding-bottom: 0;
`

export const ImageRow = styled('div')(({ theme }) => `
    display: flex;
    flex: 1;
    min-height: 0;
    gap: ${theme.spacing(1)};
`)

/** Never shows scrollbars: the fitted size is measured on it. */
export const ImageArea = styled('div')`
    flex: 1;
    min-width: 0;
    position: relative;
    background-color: #000;
`

export const Scroller = styled('div')<{ $panning: boolean }>(({ $panning }) => `
    position: absolute;
    inset: 0;
    overflow: auto;
    display: flex;
    ${$panning ? 'cursor: grabbing;' : ''}
`)

/** margin auto centres a small view and still lets a zoomed one scroll from its edge. */
export const StageBox = styled('div')`
    margin: auto;
    flex-shrink: 0;
`

export const ClassButtonRow = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: ${theme.spacing(0.5)};
`)

export const Spacer = styled('div')`
    flex: 1;
`

export const ZoomLabel = styled(Typography)`
    white-space: nowrap;
`

/**
 * Room for the thumb's hit area and value label at max: overflowing the dialog toggles a scrollbar,
 * which resizes the view, moves maxZoom and the thumb, and so makes the whole screen shake.
 */
export const ZoomSlider = styled(Slider)(({ theme }) => `
    margin-left: ${theme.spacing(4)};
    margin-right: ${theme.spacing(4)};
    width: 200px;
`)
