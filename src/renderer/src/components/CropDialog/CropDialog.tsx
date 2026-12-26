/**
 * CropDialog: rubber band + brightness / contrast / rotation preview over the picture, ported from
 * VideoEditor's image mode, plus a brush that paints details white. Enter accepts, Esc cancels (window keydown in the capture phase, so the
 * edit dialog behind never sees the keys); a neutral result counts as cancel.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import type { ImageEdit } from '@shared/domain'
import { useElementSize, useLoadedImage } from '../hooks'
import { buildImageEdit, NEUTRAL_BRIGHTNESS, NEUTRAL_CONTRAST, NEUTRAL_ROTATION, NEUTRAL_SLIDERS, type SliderValues } from './adjustments'
import { displayedSize, displayedToSource, fitScale, sourceToDisplayed, viewToImageRect, type FloatRect } from './cropMath'
import { DialogLayout, Note, PictureArea, Spacer, Title } from './CropDialog.styled'
import CropSliders from './CropSliders'
import CropStage from './CropStage'
import { clampRect, isNeutralEdit, type Size } from './geometry'
import {
  defaultBrush, displayedToSourcePoint, EMPTY_PAINT, maxBrush, movePaint, pressPaint, releasePaint, undoPaint, type PaintModel
} from './paint'
import PaintTools, { type Tool } from './PaintTools'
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
  tool: Tool
  /** Brush diameter in source pixels; null = the default of this image. */
  brush: number | null
  paint: PaintModel
}

const SEED: CropState = { sliders: NEUTRAL_SLIDERS, selection: EMPTY_SELECTION, tool: 'crop', brush: null, paint: EMPTY_PAINT }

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
        ...cur,
        sliders: next,
        selection: { ...cur.selection, rect: remapSelection(cur.selection.rect, source, cur.sliders.rotation, next.rotation) }
      }))
    },
    [source]
  )
  const setSelection = useCallback((fn: (m: SelectionModel) => SelectionModel) => {
    setState((cur) => ({ ...cur, selection: fn(cur.selection) }))
  }, [])
  const setPaint = useCallback((fn: (m: PaintModel) => PaintModel) => {
    setState((cur) => ({ ...cur, paint: fn(cur.paint) }))
  }, [])
  const setTool = useCallback((tool: Tool) => setState((cur) => ({ ...cur, tool })), [])
  const setBrush = useCallback((brush: number) => setState((cur) => ({ ...cur, brush })), [])
  return { state, setSliders, setSelection, setPaint, setTool, setBrush }
}

/** Enter accepts, Escape cancels, Ctrl+Z removes the last brush stroke; those keys are swallowed so the dialog behind never reacts. */
function useCropKeys(open: boolean, accept: () => void, cancel: () => void, undo: () => void): void {
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (e: KeyboardEvent): void => {
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON'
      const isEnter = e.key === 'Enter' && !onButton
      const isUndo = e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z'
      if (!isEnter && !isUndo && e.key !== 'Escape') return
      if (isUndo) undo()
      else if (!e.repeat) (isEnter ? accept : cancel)()
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, accept, cancel, undo])
}

export default function CropDialog({ open, image, title, onAccept, onCancel }: CropDialogProps) {
  const source: Size = useMemo(() => ({ width: image.width, height: image.height }), [image.width, image.height])
  const { state, setSliders, setSelection, setPaint, setTool, setBrush } = useCropState(open, image.url, source)
  const { ref: areaRef, size: measured } = useElementSize<HTMLDivElement>()
  const loaded = useLoadedImage(open ? image.url : null)
  const { sliders, selection, tool, paint } = state
  const painting = tool === 'paint'
  const brush = state.brush ?? defaultBrush(source)
  const display = displayedSize(source, sliders.rotation)
  const box = measured ?? FALLBACK_BOX
  const scale = fitScale(display, { width: box.width - 16, height: box.height - 16 })
  // What the preview shows is what gets written: with a crop no slider is applied (the paint is), so a
  // rectangle can be drawn only while the sliders are neutral, and the sliders are off while one exists.
  const slidersNeutral =
    sliders.brightness === NEUTRAL_BRIGHTNESS && sliders.contrast === NEUTRAL_CONTRAST && sliders.rotation === NEUTRAL_ROTATION
  const hasSelection = selection.rect !== null

  const accept = useCallback(() => {
    const rect = selection.rect
    const crop = rect === null ? null : clampRect(displayedToSource(viewToImageRect(rect, 1, display), source, sliders.rotation), source)
    const edit = buildImageEdit(crop, sliders, paint.strokes)
    if (isNeutralEdit(edit)) onCancel()
    else onAccept(edit)
  }, [selection.rect, display, source, sliders, paint.strokes, onAccept, onCancel])
  const undoStroke = useCallback(() => setPaint(undoPaint), [setPaint])
  useCropKeys(open, accept, onCancel, undoStroke)

  return (
    <Dialog open={open} onClose={onCancel} maxWidth={false} aria-labelledby="crop-dialog-title">
      <DialogLayout>
        <Title id="crop-dialog-title">
          {title === undefined ? 'Crop' : `Crop ${title}`}
        </Title>
        <CropSliders values={sliders} onChange={setSliders} disabled={hasSelection} />
        <PaintTools
          tool={tool}
          onTool={setTool}
          brush={brush}
          brushMax={maxBrush(source)}
          onBrush={setBrush}
          hasPaint={paint.strokes.length > 0}
          onUndo={undoStroke}
          onClear={() => setPaint(() => EMPTY_PAINT)}
        />
        <PictureArea ref={areaRef}>
          <CropStage
            image={loaded.image}
            source={source}
            rotation={sliders.rotation}
            adjust={{ bright: sliders.brightness / 255, contrast: sliders.contrast / 100 }}
            scale={scale}
            selection={selection.rect}
            strokes={paint.strokes}
            brush={painting ? brush : null}
            onPress={(p) => {
              if (painting) setPaint((m) => pressPaint(m, displayedToSourcePoint(p, source, sliders.rotation), brush))
              else if (slidersNeutral) setSelection((m) => pressSelection(m, p, scale))
            }}
            onMove={(p) => {
              // One screen pixel is the finest step worth keeping.
              if (painting) setPaint((m) => movePaint(m, displayedToSourcePoint(p, source, sliders.rotation), 1 / scale))
              else setSelection((m) => moveSelection(m, p, scale, display))
            }}
            onRelease={() => {
              setPaint(releasePaint)
              setSelection(releaseSelection)
            }}
          />
        </PictureArea>
        {loaded.error && (
          <Note color="error">The picture could not be loaded.</Note>
        )}
        <Note variant="caption" color="text.secondary">
          Either crop OR adjust, one at a time. Crop: drag a rectangle (corners resize); Clear selection to use the
          sliders again. Adjust: brightness, contrast and rotation apply to the whole image (the rotation keeps the
          size); double-click a slider to reset it, and reset all three to draw a rectangle.
          Paint white: drag over a detail the training must ignore; it is saved with the crop or the adjustments, and
          the label boxes stay as they are.
        </Note>
        <DialogActions>
          <Button title="Remove the crop rectangle, so the sliders can be used again" disabled={!hasSelection} onClick={() => setSelection(() => EMPTY_SELECTION)}>Clear selection</Button>
          <Spacer />
          <Button title="Close without changing the image" onClick={onCancel}>Cancel (Esc)</Button>
          <Button variant="contained" title="Apply the crop, the adjustments and the paint to the image file and save the label changes" onClick={accept}>Apply (Enter)</Button>
        </DialogActions>
      </DialogLayout>
    </Dialog>
  )
}
