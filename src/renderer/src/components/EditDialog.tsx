/** Fullscreen label editor: re-class, draw, delete GT boxes; predictions are shown read-only. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'
import type { ClassInfo, ImageEdit, ImageRecord, PredBox } from '@shared/domain'
import { toImageUrl } from '@shared/imageUrl'
import { collidingClassKeys } from '../features/review/keys'
import BoxStage from './BoxStage'
import CropDialog from './CropDialog'
import ZoomClassPanel from './ZoomClassPanel'
import {
  applyClass, clampZoom, copyPrediction, deleteBoxes, deleteSelected, dialogKeyAction, focusPoint, initEdit, isDirty,
  maxZoomFor, MIN_ZOOM, pickPred, SHIFT_CLICK_PX,
  moveDraw, pressDraw, releaseDraw, replaceWithPredictions, scrollToPlace, selectBox, stepZoom, viewPointAt,
  panScroll, SAVE_TRAIN_KEY, wheelZoom, type EditState, type ViewSpot
} from './editModel'
import { fitScale, useElementSize, useLoadedImage } from './hooks'
import { SELECTED_COLOR, type Shape } from './shapes'

const GT_COLOR = '#29b6f6'
const HOVER_COLOR = '#ffeb3b'

type Action =
  | { t: 'select'; id: string | null }
  | { t: 'press' | 'move'; x: number; y: number }
  | { t: 'release'; view: { width: number; height: number } }
  | { t: 'class'; classId: number }
  | { t: 'delete' }
  | { t: 'deleteIds'; ids: string[] }
  | { t: 'preds'; record: ImageRecord }
  | { t: 'copyPred'; pred: PredBox }

function reducer(state: EditState, a: Action): EditState {
  switch (a.t) {
    case 'select': return selectBox(state, a.id)
    case 'press': return pressDraw(state, a)
    case 'move': return moveDraw(state, a)
    case 'release': return releaseDraw(state, a.view)
    case 'class': return applyClass(state, a.classId)
    case 'delete': return deleteSelected(state)
    case 'deleteIds': return deleteBoxes(state, a.ids)
    case 'preds': return replaceWithPredictions(state, a.record.preds)
    case 'copyPred': return copyPrediction(state, a.pred)
  }
}

export interface EditDialogProps {
  record: ImageRecord
  classes: readonly ClassInfo[]
  /** May return a promise; the dialog takes no other save until it settles. */
  onSave: (boxes: EditState['boxes']) => unknown
  /** Save (`boxes`, or null when unchanged) and move the image: A = train, Ctrl+D = test. */
  onSaveAndMove: (boxes: EditState['boxes'] | null, to: 'train' | 'test' | 'validation') => unknown
  /** Crop / adjust / rotate the image in place (`boxes`: the current boxes when changed, else null). */
  onEditImage: (boxes: EditState['boxes'] | null, edit: ImageEdit) => unknown
  onCancel: () => void
}

/** The class map's hidden / shown choice is kept across images and restarts. */
const MAP_HIDDEN_KEY = 'objdet.editClassMapHidden'
function readMapHidden(): boolean {
  try {
    return window.localStorage.getItem(MAP_HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}
function writeMapHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(MAP_HIDDEN_KEY, hidden ? '1' : '0')
  } catch {
    // not saved: the choice still applies to this dialog
  }
}

export default function EditDialog({ record, classes, onSave, onSaveAndMove, onEditImage, onCancel }: EditDialogProps) {
  const [state, dispatch] = useReducer(reducer, record.gt, initEdit)
  const { ref, size } = useElementSize<HTMLDivElement>()
  const imageUrl = record.imagePath === null ? null : toImageUrl(record.imagePath, record.version)
  const { image } = useLoadedImage(imageUrl)
  /** The crop dialog is open over this one: this dialog ignores keys meanwhile. */
  const [cropOpen, setCropOpen] = useState(false)
  const nameOf = (id: number): string => classes.find((c) => c.id === id)?.name ?? `#${String(id)}`
  const classByKey = useMemo(
    () => new Map(classes.flatMap((c) => (c.key === undefined ? [] : [[c.key.toUpperCase(), c.id] as const]))),
    [classes]
  )
  // A is not a class key in this dialog (see trainKeyClass), so it is left out of this warning
  const collisions = collidingClassKeys(classes).filter((c) => c.key?.toUpperCase() !== SAVE_TRAIN_KEY)
  const trainKeyClass = classes.find((c) => c.key?.toUpperCase() === SAVE_TRAIN_KEY)
  const dirty = isDirty(record.gt, state.boxes)

  /** One save at a time: a second key press while the first is still writing is ignored. */
  const submitting = useRef(false)
  const submit = (run: () => unknown): void => {
    if (submitting.current) return
    submitting.current = true
    void Promise.resolve(run()).finally(() => {
      submitting.current = false
    })
  }
  const save = (): void => submit(() => onSave(state.boxes))
  const saveMove = (to: 'train' | 'test' | 'validation'): void => submit(() => onSaveAndMove(dirty ? state.boxes : null, to))
  const canCrop = imageUrl !== null && image !== null && image.naturalWidth > 0
  const openCrop = (): void => {
    if (canCrop && !submitting.current) setCropOpen(true)
  }
  const applyEdit = (edit: ImageEdit): void => {
    setCropOpen(false)
    submit(() => onEditImage(dirty ? state.boxes : null, edit))
  }

  // Zoom: the view is the fitted image times `zoom`, inside a scroll box. The fit is measured on the
  // outer box, which never shows scrollbars, so zoom 1 always fits without scrolling.
  // State, not a ref: the dialog body mounts one render late (portal), and the wheel listener must attach then.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  /** Image point `p` to show at spot `at` (undefined: the centre) once the new zoom is laid out. */
  const anchor = useRef<{ p: { x: number; y: number }; at: ViewSpot | undefined } | null>(null)
  /** Shift + drag in progress: where it started (mouse and scroll). */
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  /** The inner box wrapping the stage: its rect maps a Shift+click to image coordinates. */
  const stageBox = useRef<HTMLDivElement | null>(null)
  const [panning, setPanning] = useState(false)
  /** Class panel hover: these boxes are drawn highlighted. */
  const [mapHidden, setMapHidden] = useState(readMapHidden)
  const toggleMap = (): void => {
    setHoverClass(null)
    setHoverBox(null)
    setMapHidden((hidden) => {
      writeMapHidden(!hidden)
      return !hidden
    })
  }
  const [hoverClass, setHoverClass] = useState<number | null>(null)
  const [hoverBox, setHoverBox] = useState<string | null>(null)
  /** Latest zoom asked for, so wheel events that arrive before a re-render build on each other. */
  const zoomNow = useRef(MIN_ZOOM)
  const [zoomWanted, setZoomWanted] = useState(MIN_ZOOM)
  const source = { width: image?.naturalWidth ?? 0, height: image?.naturalHeight ?? 0 }
  const scale = size === null ? 1 : fitScale(source, size)
  const fit = { width: Math.floor(source.width * scale), height: Math.floor(source.height * scale) }
  const maxZoom = maxZoomFor(fit, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
  const zoom = clampZoom(zoomWanted, maxZoom)
  const viewW = Math.max(1, Math.floor(fit.width * zoom))
  const viewH = Math.max(1, Math.floor(fit.height * zoom))

  /**
   * Zooms around a spot of the view: `at` (the mouse) keeps the image point under it in place;
   * without it the selected/pending box, else the point at the view centre, goes to the middle.
   */
  const changeZoom = (next: number, at?: ViewSpot): void => {
    const target = clampZoom(next, maxZoom)
    if (target === zoomNow.current) return
    const el = scroller
    if (el !== null) {
      const content = { width: viewW, height: viewH }
      const p = at !== undefined ? viewPointAt(el, content, at) : (focusPoint(state) ?? viewPointAt(el, content))
      anchor.current = { p, at }
    }
    zoomNow.current = target
    setZoomWanted(target)
  }
  useLayoutEffect(() => {
    zoomNow.current = zoom
  })
  useLayoutEffect(() => {
    const el = scroller
    const a = anchor.current
    if (el === null || a === null) return
    anchor.current = null
    const to = scrollToPlace(a.p, el, { width: viewW, height: viewH }, a.at)
    el.scrollLeft = to.left
    el.scrollTop = to.top
  }, [viewW, viewH])

  // Ctrl + wheel zooms at the mouse. A native listener: React's wheel handler is passive and could
  // not stop the browser from scrolling (or zooming the whole page) instead.
  useEffect(() => {
    const el = scroller
    if (el === null) return undefined
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const box = el.getBoundingClientRect()
      changeZoom(wheelZoom(zoomNow.current, e.deltaY, e.deltaMode, maxZoom), { x: e.clientX - box.left, y: e.clientY - box.top })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (cropOpen) return
      const target = e.target as HTMLInputElement | null
      // Text fields keep their keys; the zoom slider's range input does not.
      if (target?.tagName === 'TEXTAREA' || (target?.tagName === 'INPUT' && target.type !== 'range')) return
      // Esc cancels even when a clicked button gave the focus back to the page (outside the dialog).
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
        return
      }
      const action = dialogKeyAction(e, classByKey)
      if (action === null) return
      e.preventDefault()
      e.stopPropagation()
      // holding a key must not save/move more than once
      if (e.repeat && (action.kind === 'save' || action.kind === 'saveMove' || action.kind === 'crop' || action.kind === 'toggleMap')) return
      if (action.kind === 'crop') openCrop()
      else if (action.kind === 'toggleMap') toggleMap()
      else if (action.kind === 'class') dispatch({ t: 'class', classId: action.classId })
      else if (action.kind === 'delete') dispatch({ t: 'delete' })
      else if (action.kind === 'zoom') changeZoom(stepZoom(zoomNow.current, action.dir, maxZoom))
      else if (action.kind === 'saveMove') saveMove(action.to)
      else save()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })
  /** Shift+click: copy the smallest prediction under the pointer into the label. */
  const copyPredAt = (clientX: number, clientY: number): void => {
    const rect = stageBox.current?.getBoundingClientRect()
    if (rect === undefined || rect.width <= 0 || rect.height <= 0) return
    const p = { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height }
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return
    const hit = pickPred(record.preds, p)
    if (hit !== null) dispatch({ t: 'copyPred', pred: hit })
  }
  const shapes: Shape[] = [
    ...record.preds.map<Shape>((p) => ({
      id: `pred:${p.id}`, box: p, color: '#e040fb', dashed: true, strokeWidth: 1.5,
      tag: `${nameOf(p.classId)} ${String(Math.round(p.conf * 100))}`, tagBelow: true
    })),
    ...state.boxes.map<Shape>((b) => {
      const hot = b.id === hoverBox || b.classId === hoverClass
      return {
        id: `gt:${b.id}`, box: b, color: b.id === state.selectedId ? SELECTED_COLOR : hot ? HOVER_COLOR : GT_COLOR,
        dashed: false, strokeWidth: hot ? 5 : 3, tag: nameOf(b.classId)
      }
    }),
    ...(state.pending === null ? [] : [{ id: 'pending', box: state.pending, color: '#ffffff', dashed: true, strokeWidth: 2, tag: 'pick a class' }])
  ]

  return (
    <Dialog open fullScreen onClose={onCancel} aria-label="Edit label">
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', p: 1, gap: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="h6" sx={{ flex: 1 }}>Edit label: {record.name}</Typography>
          <Button title="Replace all the label boxes with the boxes predicted by the model"
            onClick={() => dispatch({ t: 'preds', record })}>Use predictions as label</Button>
          <Button variant="contained" title="Save the label and close; the image stays in its folder" onClick={save} disabled={!dirty}>Save (Ctrl+S)</Button>
          <Button variant="outlined" title="Save the label, then move the image and its label to the train folder"
            onClick={() => saveMove('train')}>Save + train (A)</Button>
          <Button variant="outlined" title="Save the label, then move the image and its label to the test folder"
            onClick={() => saveMove('test')}>Save + test (Ctrl+D)</Button>
          <Button variant="outlined" title="Save the label, then move the image and its label to the validation folder"
            onClick={() => saveMove('validation')}>Save + validation (Ctrl+V)</Button>
          <Button variant="outlined" title="Crop the image, or adjust its brightness, contrast and rotation" onClick={openCrop} disabled={!canCrop}>Crop (Ctrl+X)</Button>
          <Button title="Close without saving the changes to the label" onClick={onCancel}>Cancel (Esc)</Button>
        </Box>
        {trainKeyClass !== undefined && (
          <Alert severity="warning" sx={{ py: 0 }}>
            A is Save + train in this dialog, so the class {trainKeyClass.name} has no key here: use its button.
          </Alert>
        )}
        {collisions.length > 0 && (
          <Alert severity="warning" sx={{ py: 0 }}>
            Class keys also used by triage: {collisions.map((c) => `${c.key ?? ''} = ${c.name}`).join(', ')}.
            Inside this dialog the class key wins.
          </Alert>
        )}
        <Box sx={{ display: 'flex', flex: 1, minHeight: 0, gap: 1 }}>
          <Box ref={ref} sx={{ flex: 1, minWidth: 0, position: 'relative', bgcolor: '#000' }}>
            <Box
              ref={setScroller}
              data-testid="edit-scroll"
              sx={{ position: 'absolute', inset: 0, overflow: 'auto', display: 'flex', cursor: panning ? 'grabbing' : undefined }}
              // Shift + drag moves the image. Capture phase: the press never reaches the box drawing.
              onPointerDownCapture={(e) => {
                if (!e.shiftKey || e.button !== 0 || scroller === null) return
                e.stopPropagation()
                e.preventDefault()
                e.currentTarget.setPointerCapture?.(e.pointerId)
                pan.current = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop, moved: false }
                setPanning(true)
              }}
              onPointerMoveCapture={(e) => {
                if (pan.current === null || scroller === null) return
                e.stopPropagation()
                if (Math.max(Math.abs(e.clientX - pan.current.x), Math.abs(e.clientY - pan.current.y)) >= SHIFT_CLICK_PX) pan.current.moved = true
                const to = panScroll(pan.current, { x: e.clientX, y: e.clientY })
                scroller.scrollLeft = to.left
                scroller.scrollTop = to.top
              }}
              onPointerUpCapture={(e) => {
                if (pan.current === null) return
                e.stopPropagation()
                const clicked = !pan.current.moved
                pan.current = null
                setPanning(false)
                if (clicked) copyPredAt(e.clientX, e.clientY)
              }}
              onPointerCancelCapture={() => {
                pan.current = null
                setPanning(false)
              }}
            >
              {image !== null && source.width > 0 && (
                // margin auto centres a small view and still lets a zoomed one scroll from its edge
                <Box ref={stageBox} sx={{ m: 'auto', flexShrink: 0 }}>
                  <BoxStage
                    image={image}
                    width={viewW}
                    height={viewH}
                    shapes={shapes}
                    pending={state.draft}
                    selectedId={state.selectedId === null ? null : `gt:${state.selectedId}`}
                    onPress={(p) => dispatch({ t: 'press', ...p })}
                    onMove={(p) => dispatch({ t: 'move', ...p })}
                    onRelease={() => dispatch({ t: 'release', view: { width: viewW, height: viewH } })}
                  />
                </Box>
              )}
            </Box>
            {!mapHidden && <ZoomClassPanel
              boxes={state.boxes}
              classes={classes}
              boxColor={GT_COLOR}
              selectedId={state.selectedId}
              onHoverGroup={setHoverClass}
              onHoverBox={setHoverBox}
              onPickGroup={(classId, shift) => {
                const ids = state.boxes.filter((b) => b.classId === classId).map((b) => b.id)
                if (shift) {
                  setHoverClass(null)
                  dispatch({ t: 'deleteIds', ids })
                } else dispatch({ t: 'select', id: ids[0] ?? null })
              }}
              onPickBox={(box, shift) => {
                if (shift) {
                  setHoverBox(null)
                  dispatch({ t: 'deleteIds', ids: [box.id] })
                } else dispatch({ t: 'select', id: box.id })
              }}
            />}
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary">
          Click a box to select, drag to draw, then pick a class. Delete removes. Ctrl + wheel zooms at the mouse;
          Ctrl +/− zooms on the selected box. Shift + drag moves the image. Shift+click a model box copies it into the label. In the panel: click picks, Shift+click deletes.
          Ctrl+X crops / adjusts / rotates the image (the boxes follow the crop). Ctrl+H hides / shows the class map.
        </Typography>
        <Box data-testid="edit-class-row" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}>
          {classes.map((c) => (
            <Button key={c.id} size="small" variant="outlined" title={`Give the class ${c.name} to the selected or newly drawn box`}
              onClick={(e) => { e.currentTarget.blur(); dispatch({ t: 'class', classId: c.id }) }}
              disabled={state.pending === null && state.selectedId === null}>
              {c.name}{c.key === undefined ? '' : ` (${c.key})`}
            </Button>
          ))}
          <Button size="small" color="error" title="Remove the selected box from the label (Delete key)"
            onClick={(e) => { e.currentTarget.blur(); dispatch({ t: 'delete' }) }}
            disabled={state.pending === null && state.selectedId === null}>Delete box</Button>
          <Box sx={{ flex: 1 }} />
          <Button size="small" title="Show or hide the list of classes and boxes over the image"
            onClick={(e) => { e.currentTarget.blur(); toggleMap() }}>
            {mapHidden ? 'Show class map' : 'Hide class map'} (Ctrl+H)
          </Button>
          <Typography variant="caption" data-testid="zoom-label"
            title="Current zoom. Ctrl + wheel zooms at the mouse, Ctrl +/− zooms on the selected box, Ctrl 0 fits the image" sx={{ whiteSpace: 'nowrap' }}>
            Zoom {Math.round(zoom * 100)}% (Ctrl 0 fits)
          </Typography>
          <Slider
            size="small"
            aria-label="Zoom"
            title="Drag to zoom the image in or out"
            min={MIN_ZOOM}
            max={maxZoom}
            step={0.05}
            value={zoom}
            disabled={maxZoom <= MIN_ZOOM}
            valueLabelDisplay="auto"
            valueLabelFormat={(v) => `${String(Math.round(v * 100))}%`}
            onChange={(_e, v) => changeZoom(Array.isArray(v) ? (v[0] ?? MIN_ZOOM) : v)}
            // Room for the thumb's hit area and value label at max: overflowing the dialog toggles a scrollbar,
            // which resizes the view, moves maxZoom and the thumb, and so makes the whole screen shake.
            sx={{ mx: 4, width: 200 }}
          />
        </Box>
      </Box>
      {canCrop && (
        <CropDialog
          open={cropOpen}
          image={{ url: imageUrl, width: image.naturalWidth, height: image.naturalHeight }}
          title={record.name}
          onAccept={applyEdit}
          onCancel={() => setCropOpen(false)}
        />
      )}
    </Dialog>
  )
}
