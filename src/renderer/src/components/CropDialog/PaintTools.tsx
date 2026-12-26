/** What the mouse does over the picture (crop or paint white), the brush size and the paint undo. */
import Button from '@mui/material/Button'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { BRUSH_MIN } from './paint'
import { BrushLabel, BrushSlider, ToolsRoot } from './PaintTools.styled'

export type Tool = 'crop' | 'paint'

interface Props {
  tool: Tool
  onTool: (tool: Tool) => void
  brush: number
  brushMax: number
  onBrush: (size: number) => void
  hasPaint: boolean
  onUndo: () => void
  onClear: () => void
}

export default function PaintTools({ tool, onTool, brush, brushMax, onBrush, hasPaint, onUndo, onClear }: Props) {
  return (
    <ToolsRoot>
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="Mouse tool"
        value={tool}
        // The focus leaves the button, so Enter applies the dialog instead of pressing it again.
        onChange={(e, next: Tool | null) => {
          ;(e.currentTarget as HTMLElement).blur()
          if (next !== null) onTool(next)
        }}
      >
        <ToggleButton value="crop" title="Drag on the image to draw the crop rectangle">Crop</ToggleButton>
        <ToggleButton value="paint" title="Paint over a detail in white, so the training ignores it">Paint white</ToggleButton>
      </ToggleButtonGroup>
      <BrushLabel variant="caption" id="paint-brush">Brush: {brush} px</BrushLabel>
      <BrushSlider
        size="small"
        aria-labelledby="paint-brush"
        title="Brush width, in pixels of the image"
        min={BRUSH_MIN}
        max={brushMax}
        value={brush}
        disabled={tool !== 'paint'}
        onChange={(_, v) => onBrush(Array.isArray(v) ? (v[0] ?? BRUSH_MIN) : v)}
      />
      <Button title="Remove the last brush stroke" disabled={!hasPaint}
        onClick={(e) => { e.currentTarget.blur(); onUndo() }}>Undo stroke (Ctrl+Z)</Button>
      <Button title="Remove all the white paint" disabled={!hasPaint}
        onClick={(e) => { e.currentTarget.blur(); onClear() }}>Clear paint</Button>
    </ToolsRoot>
  )
}
