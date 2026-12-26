/** One panel of the strip: loads the image, fits it, draws GT (solid) and predictions (dashed). */
import { useMemo } from 'react'
import Typography from '@mui/material/Typography'
import { toImageUrl } from '@shared/imageUrl'
import type { ImageRow } from '../features/review/filtering'
import BoxStage from './BoxStage'
import { fitScale, useElementSize, useLoadedImage } from './hooks'
import { FileCaption, ImageArea, PanelRoot } from './ImagePanel.styled'
import { buildShapes, type ClassNames } from './shapes'

export interface ImagePanelProps {
  row: ImageRow
  active: boolean
  classNameOf: ClassNames
  showGt: boolean
  showPred: boolean
  hideTags: boolean
  onActivate: () => void
  /** Shift+click on the image opens the edit dialog for this panel. */
  onEdit: () => void
}

export default function ImagePanel(props: ImagePanelProps) {
  const { row, active, classNameOf, showGt, showPred, hideTags, onActivate, onEdit } = props
  const { ref, size } = useElementSize<HTMLDivElement>()
  const path = row.record.imagePath
  const { image } = useLoadedImage(path === null ? null : toImageUrl(path, row.record.version))
  const source = { width: image?.naturalWidth ?? 0, height: image?.naturalHeight ?? 0 }
  const scale = size === null ? 1 : fitScale(source, size)
  const shapes = useMemo(
    () => buildShapes(row.rows, classNameOf, { showGt, showPred, hideTags }),
    [row.rows, classNameOf, showGt, showPred, hideTags]
  )
  return (
    <PanelRoot
      data-testid="image-panel"
      $active={active}
      onClick={(e) => (e.shiftKey ? onEdit() : onActivate())}
      // Shift+click would otherwise extend a text selection across the page
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault() }}
    >
      <ImageArea ref={ref}>
        {path === null && <Typography color="error">Image not found on disk</Typography>}
        {image !== null && source.width > 0 && (
          <BoxStage
            image={image}
            width={Math.max(1, Math.round(source.width * scale))}
            height={Math.max(1, Math.round(source.height * scale))}
            shapes={shapes}
          />
        )}
      </ImageArea>
      <FileCaption variant="caption" noWrap title="File name · folder. Click the image to select it, Shift+click to edit it">
        {row.name} · {row.record.split}
      </FileCaption>
    </PanelRoot>
  )
}
