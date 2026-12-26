/** Styles of Header. */
import { styled } from '@mui/material/styles'
import Typography from '@mui/material/Typography'

export const HeaderRoot = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1.5)};
    flex-wrap: wrap;
`)

export const RunInfo = styled(Typography)`
    font-family: monospace;
`

export const Legend = styled('div')(({ theme }) => `
    display: flex;
    gap: ${theme.spacing(1.5)};
    margin-left: auto;
`)

export const LegendItem = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    gap: ${theme.spacing(0.5)};
`)

export const LegendSwatch = styled('div')<{ $color: string; $dashed: boolean }>(({ $color, $dashed }) => `
    width: 14px;
    height: 10px;
    border: 2px ${$dashed ? 'dashed' : 'solid'} ${$color};
`)
