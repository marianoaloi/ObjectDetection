/** Styles of CreateDatabaseDialog. */
import { styled } from '@mui/material/styles'
import Button from '@mui/material/Button'
import DialogContent from '@mui/material/DialogContent'
import Typography from '@mui/material/Typography'

export const Content = styled(DialogContent)(({ theme }) => `
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(1.5)};
`)

export const PathRowRoot = styled('div')(({ theme }) => `
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
`)

export const PickButton = styled(Button)`
    min-width: 150px;
`

/** A path has no spaces to wrap at: break it anywhere. */
export const PathText = styled(Typography)`
    word-break: break-all;
`

export const ModelInfo = styled('div')(({ theme }) => `
    padding-left: ${theme.spacing(1)};
    border-left: 2px solid ${theme.palette.divider};
`)

export const Thresholds = styled('div')(({ theme }) => `
    display: flex;
    gap: ${theme.spacing(2)};
    padding-top: ${theme.spacing(0.5)};
`)
