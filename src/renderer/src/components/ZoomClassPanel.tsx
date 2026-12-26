/**
 * Floating panel over the edit dialog's image (ported from VideoEditor's RecognitionCanvas/
 * ZoomClassPanel): lists the classes present among the label's boxes, alphabetically, each with
 * one row per box. Hovering a class or a box highlights it on the image; clicking picks it and
 * Shift+click deletes it. Each class is expanded by default; its chevron collapses it.
 */
import { useState } from 'react'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Box from '@mui/material/Box'
import type { ClassInfo, GtBox } from '@shared/domain'
import {
  BoxLabelText, BoxRow, ClassMetaText, ClassNameText, ClassRow, ExpandToggleButton, PanelRoot, SourceDot,
  SubgroupContainer
} from './ZoomClassPanel.styled'

export interface ZoomClassPanelProps {
  boxes: readonly GtBox[]
  classes: readonly ClassInfo[]
  /** Colour of the dot in front of each box (the colour of label boxes on the image). */
  boxColor: string
  selectedId: string | null
  onHoverGroup: (classId: number | null) => void
  onHoverBox: (boxId: string | null) => void
  onPickGroup: (classId: number, shiftKey: boolean) => void
  onPickBox: (box: GtBox, shiftKey: boolean) => void
}

export default function ZoomClassPanel({
  boxes, classes, boxColor, selectedId, onHoverGroup, onHoverBox, onPickGroup, onPickBox
}: ZoomClassPanelProps) {
  // Tracking collapsed (not expanded) ids makes every class, even a new one, start expanded.
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  const toggleExpanded = (classId: number): void => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(classId)) next.delete(classId)
      else next.add(classId)
      return next
    })
  }

  const present = new Set(boxes.map((box) => box.classId))
  // A class id missing from the class list still gets a row, so no box is hidden from the panel.
  const known = classes.filter((c) => present.has(c.id))
  const unknown = [...present].filter((id) => !classes.some((c) => c.id === id)).map<ClassInfo>((id) => ({ id, name: `#${String(id)}` }))
  const imageClasses: ClassInfo[] = [...known, ...unknown].sort((a, b) => a.name.localeCompare(b.name))
  if (imageClasses.length === 0) return null

  return (
    <PanelRoot data-testid="edit-class-panel" onPointerDown={(e) => e.stopPropagation()}>
      {imageClasses.map((entry) => {
        const classBoxes = boxes.filter((box) => box.classId === entry.id)
        const isExpanded = !collapsed.has(entry.id)
        return (
          <Box key={entry.id}>
            <ClassRow
              data-testid="edit-class-item"
              title="Click selects the first box of this class; Shift+click deletes all its boxes"
              role="button"
              tabIndex={-1}
              onMouseEnter={() => onHoverGroup(entry.id)}
              onMouseLeave={() => onHoverGroup(null)}
              onClick={(event) => onPickGroup(entry.id, event.shiftKey)}
            >
              <ExpandToggleButton
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
                title={isExpanded ? 'Hide the boxes of this class in the list' : 'List the boxes of this class'}
                size="small"
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation()
                  event.currentTarget.blur()
                  toggleExpanded(entry.id)
                }}
              >
                {isExpanded ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
              </ExpandToggleButton>
              <ClassNameText component="span">{entry.name}</ClassNameText>
              <ClassMetaText component="span">({classBoxes.length})</ClassMetaText>
              {entry.key !== undefined && <ClassMetaText component="span">[{entry.key}]</ClassMetaText>}
            </ClassRow>
            {isExpanded && (
              <SubgroupContainer>
                {classBoxes.map((box, index) => (
                  <BoxRow
                    key={box.id}
                    data-testid="edit-class-subitem"
                    title="Click selects this box; Shift+click deletes it"
                    role="button"
                    tabIndex={-1}
                    aria-selected={box.id === selectedId}
                    sx={box.id === selectedId ? { bgcolor: 'rgba(255, 255, 255, 0.25)' } : undefined}
                    onMouseEnter={() => onHoverBox(box.id)}
                    onMouseLeave={() => onHoverBox(null)}
                    onClick={(event) => onPickBox(box, event.shiftKey)}
                  >
                    <SourceDot $color={boxColor} />
                    <BoxLabelText component="span">Box {index + 1}</BoxLabelText>
                  </BoxRow>
                ))}
              </SubgroupContainer>
            )}
          </Box>
        )
      })}
    </PanelRoot>
  )
}
