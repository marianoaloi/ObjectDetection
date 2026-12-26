/** Styles of PaintTools. */
import { styled } from '@mui/material/styles'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'

export const ToolsRoot = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: ${theme.spacing(1.5)};
    padding: 0 ${theme.spacing(3)} ${theme.spacing(1)};
`)

export const BrushLabel = styled(Typography)`
    min-width: 100px;
    white-space: nowrap;
`

export const BrushSlider = styled(Slider)`
    width: 200px;
`
