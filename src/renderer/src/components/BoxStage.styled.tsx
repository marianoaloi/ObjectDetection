/** Styles of BoxStage. The size changes with every zoom step, so it stays an inline style. */
import { styled } from '@mui/material/styles'

export const StageRoot = styled('div')<{ $interactive: boolean }>(({ $interactive }) => `
    touch-action: none;
    cursor: ${$interactive ? 'crosshair' : 'default'};
`)
