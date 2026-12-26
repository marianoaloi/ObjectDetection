/**
 * CropDialog: rubber band + brightness / contrast / rotation preview over the picture, ported from
 * VideoEditor's image mode. Enter accepts, Esc cancels (window keydown in the capture phase, so the
 * edit dialog behind never sees the keys); a neutral result counts as cancel.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Typography from '@mui/material/Typography'
import type { ImageEdit } from '@shared/domain'
import { useElementSize, useLoadedImage } from '../hooks'
import { buildImageEdit, NEUTRAL_BRIGHTNESS, NEUTRAL_CONTRAST, NEUTRAL_ROTATION, NEUTRAL_SLIDERS, type SliderValues } from './adjustments'
import { displayedSize, displayedToSource, fitScale, sourceToDisplayed, viewToImageRect, type FloatRect } from './cropMath'
import CropSliders from './CropSliders'
import CropStage from './CropStage'
import { clampRect, isNeutralEdit, type Size } from './geometry'
import { EMPTY_SELECTION, moveSelection, pressSelection, releaseSelection, type SelectionModel } from './selection'

export interface CropImage {
  /** Image URL (`toImageUrl`). */
  url: string
  /** Source pixel size of that image. */
  width: number
  height: number
}

export interface CropDialogProps {
  open: boolean
  image: CropImage
  /** Shown in the title, e.g. the file name. */
  title?: string
  /** Called with the edit when it is not neutral; a neutral result calls `onCancel` instead. */
  onAccept: (edit: ImageEdit) => void
  onCancel: () => void
}

const FALLBACK_BOX: Size = { width: 800, height: 500 }

interface CropState {
  sliders: SliderValues
  selection: SelectionModel
}

const SEED: CropState = { sliders: NEUTRAL_SLIDERS, selection: EMPTY_SELECTION }

/** Keeps the band on the same part of the picture when the preview rotation changes. */
function remapSelection(rect: FloatRect | null, source: Size, from: number, to: number): FloatRect | null {
  if (rect === null) return null
  return sourceToDisplayed(displayedToSource(rect, source, from), source, to)
}

function useCropState(open: boolean, url: string, source: Size) {
  const [state, setState] = useState<CropState>(SEED)
  useEffect(() => {
    if (open) setState(SEED)
  }, [open, url])
  const setSliders = useCallback(
    (next: SliderValues) => {
      setState((cur) => ({
        sliders: next,
        selection: { ...cur.selection, rect: remapSelection(cur.selection.rect, source, cur.sliders.rotation, next.rotation) }
      }))
    },
    [source]
  )
  const setSelection = useCallback((fn: (m: SelectionModel) => SelectionModel) => {
    setState((cur) => ({ ...cur, selection: fn(cur.selection) }))
  }, [])
  return { state, setSliders, setSelection }
}

/** Enter accepts, Escape cancels; those keys are swallowed so the dialog behind never reacts. */
function useCropKeys(open: boolean, accept: () => void, cancel: () => void): void {
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (e: KeyboardEvent): void => {
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON'
      const isEnter = e.key === 'Enter' && !onButton
      if (!isEnter && e.key !== 'Escape') return
      if (!e.repeat) (isEnter ? accept : cancel)()
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, accept, cancel])
}

export default function CropDialog({ open, image, title, onAccept, onCancel }: CropDialogProps) {
  const source: Size = useMemo(() => ({ width: image.width, height: image.height }), [image.width, image.height])
  const { state, setSliders, setSelection } = useCropState(open, image.url, source)
  const { ref: areaRef, size: measured } = useElementSize<HTMLDivElement>()
  const loaded = useLoadedImage(open ? image.url : null)
  const { sliders, selection } = state
  const display = displayedSize(source, sliders.rotation)
  const box = measured ?? FALLBACK_BOX
  const scale = fitScale(display, { width: box.width - 16, height: box.height - 16 })
  // What the preview shows is what gets written: with a crop ONLY the crop is applied, so a
  // rectangle can be drawn only while the sliders are neutral, and the sliders are off while one exists.
  const slidersNeutral =
    sliders.brightness === NEUTRAL_BRIGHTNESS && sliders.contrast === NEUTRAL_CONTRAST && sliders.rotation === NEUTRAL_ROTATION
  const hasSelection = selection.rect !== null

  const accept = useCallback(() => {
    const rect = selection.rect
    const crop = rect === null ? null : clampRect(displayedToSource(viewToImageRect(rect, 1, display), source, sliders.rotation), source)
    const edit = buildImageEdit(crop, sliders)
    if (isNeutralEdit(edit)) onCancel()
    else onAccept(edit)
  }, [selection.rect, display, source, sliders, onAccept, onCancel])
  useCropKeys(open, accept, onCancel)

  return (
    <Dialog open={open} onClose={onCancel} maxWidth={false} aria-labelledby="crop-dialog-title">
      <Box sx={{ width: '92vw', height: '88vh', display: 'flex', flexDirection: 'column' }}>
        <DialogTitle id="crop-dialog-title" sx={{ pb: 1 }}>
          {title === undefined ? 'Crop' : `Crop ${title}`}
        </DialogTitle>
        <CropSliders values={sliders} onChange={setSliders} disabled={hasSelection} />
        <DialogContent
          ref={areaRef}
          sx={{ flex: 1, minHeight: 0, display: 'flex', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', bgcolor: 'action.hover' }}
        >
          <CropStage
            image={loaded.image}
            source={source}
            rotation={sliders.rotation}
            adjust={{ bright: sliders.brightness / 255, contrast: sliders.contrast / 100 }}
            scale={scale}
            selection={selection.rect}
            onPress={(p) => { if (slidersNeutral) setSelection((m) => pressSelection(m, p, scale)) }}
            onMove={(p) => setSelection((m) => moveSelection(m, p, scale, display))}
            onRelease={() => setSelection(releaseSelection)}
          />
        </DialogContent>
        {loaded.error && (
          <Typography color="error" sx={{ px: 3 }}>The picture could not be loaded.</Typography>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ px: 3 }}>
          Either crop OR adjust, one at a time. Crop: drag a rectangle (corners resize); Clear selection to use the
          sliders again. Adjust: brightness, contrast and rotation apply to the whole image (the rotation keeps the
          size); double-click a slider to reset it, and reset all three to draw a rectangle.
        </Typography>
        <DialogActions>
          <Button title="Remove the crop rectangle, so the sliders can be used again" disabled={!hasSelection} onClick={() => setSelection(() => EMPTY_SELECTION)}>Clear selection</Button>
          <Box sx={{ flex: 1 }} />
          <Button title="Close without changing the image" onClick={onCancel}>Cancel (Esc)</Button>
          <Button variant="contained" title="Apply the crop or the adjustments to the image file and save the label changes" onClick={accept}>Apply (Enter)</Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
