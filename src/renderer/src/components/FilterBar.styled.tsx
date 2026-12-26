/** Styles of FilterBar. */
import { styled } from '@mui/material/styles'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

export const FilterBarRoot = styled('div')(({ theme }) => `
    display: flex;
    align-items: flex-start;
    gap: ${theme.spacing(1)};
    flex-wrap: wrap;
`)

export const SmallSelect = styled(TextField)`
    min-width: 90px;
`

export const MediumSelect = styled(TextField)`
    min-width: 120px;
`

export const ResultSelect = styled(TextField)`
    min-width: 130px;
`

export const SortSelect = styled(TextField)`
    min-width: 150px;
`

export const ExpressionField = styled(TextField)`
    width: 170px;
`

export const FilterCount = styled(Typography)`
    align-self: center;
`
