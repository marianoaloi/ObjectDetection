/** Styles of CropDialog. */
import { styled } from '@mui/material/styles'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Typography from '@mui/material/Typography'

export const DialogLayout = styled('div')`
    width: 92vw;
    height: 88vh;
    display: flex;
    flex-direction: column;
`

export const Title = styled(DialogTitle)(({ theme }) => `
    padding-bottom: ${theme.spacing(1)};
`)

export const PictureArea = styled(DialogContent)(({ theme }) => `
    flex: 1;
    min-height: 0;
    display: flex;
    justify-content: center;
    align-items: center;
    overflow: hidden;
    background-color: ${theme.palette.action.hover};
`)

export const Note = styled(Typography)(({ theme }) => `
    padding-left: ${theme.spacing(3)};
    padding-right: ${theme.spacing(3)};
`)

export const Spacer = styled('div')`
    flex: 1;
`
