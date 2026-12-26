/** Styles of ReviewScreen. */
import { styled } from '@mui/material/styles'
import Typography from '@mui/material/Typography'

export const ScreenRoot = styled('div')(({ theme }) => `
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: ${theme.spacing(1)};
    gap: ${theme.spacing(1)};
`)

export const Hint = styled(Typography)(({ theme }) => `
    padding: ${theme.spacing(2)};
`)

export const PanelStrip = styled('div')(({ theme }) => `
    display: flex;
    gap: ${theme.spacing(1)};
    flex: 1;
    min-height: 0;
`)
