/** Styles of ImagePanel. */
import { styled } from '@mui/material/styles'
import Typography from '@mui/material/Typography'

export const PanelRoot = styled('div')<{ $active: boolean }>(({ theme, $active }) => `
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background-color: #000;
    border: 2px solid ${$active ? theme.palette.primary.main : 'transparent'};
    overflow: hidden;
`)

export const ImageArea = styled('div')`
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
`

export const FileCaption = styled(Typography)(({ theme }) => `
    padding-left: ${theme.spacing(0.5)};
    padding-right: ${theme.spacing(0.5)};
    background-color: rgba(0, 0, 0, 0.65);
`)
