/** Styles of StatsPanel. */
import { styled } from '@mui/material/styles'
import Table from '@mui/material/Table'
import TableCell from '@mui/material/TableCell'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'

/** "$" props are for the styles only: MUI components would pass them on to the DOM. */
const styleProps = { shouldForwardProp: (prop: PropertyKey) => !String(prop).startsWith('$') }

export const StatsRoot = styled('div')(({ theme }) => `
    display: flex;
    gap: ${theme.spacing(2)};
    overflow: auto;
    max-height: 230px;
`)

export const StatsTable = styled(Table)(({ theme }) => `
    width: auto;

    & td, & th {
        padding: ${theme.spacing(0.25)} ${theme.spacing(1)};
    }
`)

/** A row that filters on click; the .maloi "focus" classes stand out, the "unfocus" ones fade. */
export const ClassRow = styled(TableRow, styleProps)<{ $focus?: boolean; $dim?: boolean }>(({ $focus, $dim }) => `
    cursor: pointer;
    opacity: ${$dim ? 0.45 : 1};
    ${$focus ? 'font-weight: 700; background-color: rgba(108, 182, 255, 0.08);' : ''}
`)

export const ClassNameCell = styled(TableCell, styleProps)<{ $focus: boolean }>(({ $focus }) => `
    font-weight: ${$focus ? 700 : 400};
`)

export const PairList = styled('div')`
    min-width: 190px;
`

export const PairRow = styled(Typography)(({ theme }) => `
    cursor: pointer;

    &:hover {
        background-color: ${theme.palette.action.hover};
    }
`)
