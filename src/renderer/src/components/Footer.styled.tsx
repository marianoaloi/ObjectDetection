/** Styles of Footer. */
import { styled } from '@mui/material/styles'
import Typography from '@mui/material/Typography'

export const FooterRoot = styled('div')(({ theme }) => `
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(0.5)};
`)

export const ActionRow = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
    flex-wrap: wrap;
`)

export const Description = styled(Typography)`
    font-family: monospace;
`
