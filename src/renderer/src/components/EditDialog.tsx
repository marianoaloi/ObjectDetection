/** Fullscreen label editor: re-class, draw, delete GT boxes; predictions are shown read-only. */
import { useEffect, useMemo, useReducer } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import Typography from '@mui/material/Typography'
import type { ClassInfo, ImageRecord } from '@shared/domain'
import { toImageUrl } from '@shared/imageUrl'
import { collidingClassKeys } from '../features/review/keys'
import BoxStage from './BoxStage'
import {
  applyClass, deleteSelected, dialogKeyAction, initEdit, isDirty, moveDraw, pressDraw,
  releaseDraw, replaceWithPredictions, selectBox, type EditState
} from './editModel'
import { fitScale, useElementSize, useLoadedImage } from './hooks'
import { SELECTED_COLOR, type Shape } from './shapes'

type Action =
  | { t: 'select'; id: string | null }
  | { t: 'press' | 'move'; x: number; y: number }
  | { t: 'release'; view: { width: number; height: number } }
  | { t: 'class'; classId: number }
  | { t: 'delete' }
  | { t: 'preds'; record: ImageRecord }

function reducer(state: EditState, a: Action): EditState {
  switch (a.t) {
    case 'select': return selectBox(state, a.id)
    case 'press': return pressDraw(state, a)
    case 'move': return moveDraw(state, a)
    case 'release': return releaseDraw(state, a.view)
    case 'class': return applyClass(state, a.classId)
    case 'delete': return deleteSelected(state)
    case 'preds': return replaceWithPredictions(state, a.record.preds)
  }
}

export interface EditDialogProps {
  record: ImageRecord
  classes: readonly ClassInfo[]
  onSave: (boxes: EditState['boxes']) => void
  onCancel: () => void
}

export default function EditDialog({ record, classes, onSave, onCancel }: EditDialogProps) {
  const [state, dispatch] = useReducer(reducer, record.gt, initEdit)
  const { ref, size } = useElementSize<HTMLDivElement>()
  const { image } = useLoadedImage(record.imagePath === null ? null : toImageUrl(record.imagePath, record.version))
  const nameOf = (id: number): string => classes.find((c) => c.id === id)?.name ?? `#${String(id)}`
  const classByKey = useMemo(
    () => new Map(classes.flatMap((c) => (c.key === undefined ? [] : [[c.key.toUpperCase(), c.id] as const]))),
    [classes]
  )
  const collisions = collidingClassKeys(classes)
  const dirty = isDirty(record.gt, state.boxes)
  const save = (): void => onSave(state.boxes)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return
      const action = dialogKeyAction(e, classByKey)
      if (action === null) return
      e.preventDefault()
      e.stopPropagation()
      if (action.kind === 'class') dispatch({ t: 'class', classId: action.classId })
      else if (action.kind === 'delete') dispatch({ t: 'delete' })
      else onSave(state.boxes)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [classByKey, onSave, state.boxes])

  const source = { width: image?.naturalWidth ?? 0, height: image?.naturalHeight ?? 0 }
  const scale = size === null ? 1 : fitScale(source, size)
  const viewW = Math.max(1, Math.round(source.width * scale))
  const viewH = Math.max(1, Math.round(source.height * scale))
  const shapes: Shape[] = [
    ...record.preds.map<Shape>((p) => ({
      id: `pred:${p.id}`, box: p, color: '#e040fb', dashed: true, strokeWidth: 1.5,
      tag: `${nameOf(p.classId)} ${String(Math.round(p.conf * 100))}`, tagBelow: true
    })),
    ...state.boxes.map<Shape>((b) => ({
      id: `gt:${b.id}`, box: b, color: b.id === state.selectedId ? SELECTED_COLOR : '#29b6f6',
      dashed: false, strokeWidth: 3, tag: nameOf(b.classId)
    })),
    ...(state.pending === null ? [] : [{ id: 'pending', box: state.pending, color: '#ffffff', dashed: true, strokeWidth: 2, tag: 'pick a class' }])
  ]

  return (
    <Dialog open fullScreen onClose={onCancel} aria-label="Edit label">
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', p: 1, gap: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="h6" sx={{ flex: 1 }}>Edit label: {record.name}</Typography>
          <Button onClick={() => dispatch({ t: 'preds', record })}>Use predictions as label</Button>
          <Button variant="contained" onClick={save} disabled={!dirty}>Save (Ctrl+S)</Button>
          <Button onClick={onCancel}>Cancel (Esc)</Button>
        </Box>
        {collisions.length > 0 && (
          <Alert severity="warning" sx={{ py: 0 }}>
            Class keys also used by triage: {collisions.map((c) => `${c.key ?? ''} = ${c.name}`).join(', ')}.
            Inside this dialog the class key wins.
          </Alert>
        )}
        <Box sx={{ display: 'flex', flex: 1, minHeight: 0, gap: 1 }}>
          <Box ref={ref} sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: '#000' }}>
            {image !== null && source.width > 0 && (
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
            )}
          </Box>
          <Box sx={{ width: 190, display: 'flex', flexDirection: 'column', gap: 0.5, overflow: 'auto' }}>
            <Typography variant="caption">
              Click a box to select, drag to draw, then pick a class. Delete removes.
            </Typography>
            {classes.map((c) => (
              <Button key={c.id} variant="outlined" onClick={() => dispatch({ t: 'class', classId: c.id })}
                disabled={state.pending === null && state.selectedId === null}>
                {c.name}{c.key === undefined ? '' : ` (${c.key})`}
              </Button>
            ))}
            <Button color="error" onClick={() => dispatch({ t: 'delete' })}
              disabled={state.pending === null && state.selectedId === null}>Delete box</Button>
          </Box>
        </Box>
      </Box>
    </Dialog>
  )
}
