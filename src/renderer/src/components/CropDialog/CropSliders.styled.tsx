/** Styles of CropSliders. */
import { styled } from '@mui/material/styles'

export const SlidersRoot = styled('div')(({ theme }) => `
    display: flex;
    gap: ${theme.spacing(2)};
    padding-left: ${theme.spacing(2)};
    padding-right: ${theme.spacing(2)};
    flex-wrap: wrap;
`)

export const SliderRowRoot = styled('div')(({ theme }) => `
    flex: 1;
    min-width: 180px;
    padding-left: ${theme.spacing(1)};
    padding-right: ${theme.spacing(1)};
`)
