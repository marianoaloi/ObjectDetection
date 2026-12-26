import { useCallback, useState } from 'react'
import Typography from '@mui/material/Typography'
import { useAppDispatch, useAppSelector, useAppStore } from '../store/hooks'
import { selectClassNameFn } from '../features/review/classNames'
import { useTriageKeys, type TriageAction } from '../features/review/keys'
import {
  activePanelSet, editClosed, editOpened, hideTagsToggled, panelCountSet
} from '../features/review/reviewSlice'
import { selectActiveRow, selectPosition, selectVisibleRows } from '../features/review/selectors'
import { editImageOf, goNext, goPrev, moveCurrent, saveAndMove, saveLabel, undoLast } from '../features/review/thunks'
import CreateDatabaseDialog from './CreateDatabaseDialog'
import EditDialog from './EditDialog'
import FilterBar from './FilterBar'
import Footer from './Footer'
import Header from './Header'
import ImagePanel from './ImagePanel'
import { Hint, PanelStrip, ScreenRoot } from './ReviewScreen.styled'
import StatsPanel from './StatsPanel'

export default function ReviewScreen() {
  const dispatch = useAppDispatch()
  const store = useAppStore()
  const status = useAppSelector((s) => s.dataset.status)
  const error = useAppSelector((s) => s.dataset.error)
  const classSet = useAppSelector((s) => s.dataset.classSet)
  const review = useAppSelector((s) => s.review)
  const rows = useAppSelector(selectVisibleRows)
  const position = useAppSelector(selectPosition)
  const classNameOf = useAppSelector(selectClassNameFn)
  const editOpen = review.editOpen
  const [createOpen, setCreateOpen] = useState(false)

  const run = useCallback(
    (action: TriageAction): void => {
      switch (action.kind) {
        case 'move': void dispatch(moveCurrent(action.to)); break
        case 'next': dispatch(goNext()); break
        case 'prev': dispatch(goPrev()); break
        case 'undo': void dispatch(undoLast()); break
        case 'hideTags': dispatch(hideTagsToggled()); break
        case 'panels': dispatch(panelCountSet(action.count)); break
        case 'edit':
          if (selectActiveRow(store.getState()) !== null) dispatch(editOpened())
          break
      }
    },
    [dispatch, store]
  )
  useTriageKeys(!editOpen && !createOpen, run)

  const editRow = editOpen ? selectActiveRow(store.getState()) : null

  return (
    <ScreenRoot>
      <Header onCreateDatabase={() => setCreateOpen(true)} />
      {status === 'loading' && <Typography>Loading dataset…</Typography>}
      {status === 'error' && <Typography color="error">{error}</Typography>}
      {status === 'idle' && <Hint>Use the menu to open a dataset folder (the one with compare_results.db) or to create a database.</Hint>}
      {classSet !== null && (
        <>
          {review.showStats && (
            <>
              <StatsPanel />
              <FilterBar />
            </>
          )}
          <PanelStrip>
            {rows.length === 0 && (
              <Hint>No images match the filters.{review.showStats ? '' : ' Use Menu > Show analysis and filters to change them.'}</Hint>
            )}
            {rows.map((row, i) => (
              <ImagePanel
                key={row.name}
                row={row}
                active={i === review.activePanel}
                classNameOf={classNameOf}
                showGt={review.showGt}
                showPred={review.showPred}
                hideTags={review.hideTags}
                onActivate={() => dispatch(activePanelSet(i))}
                onEdit={() => {
                  dispatch(activePanelSet(i))
                  if (selectActiveRow(store.getState()) !== null) dispatch(editOpened())
                }}
              />
            ))}
          </PanelStrip>
          <Footer />
        </>
      )}
      {editRow !== null && classSet !== null && (
        <EditDialog
          key={`${editRow.name}:${String(editRow.record.version)}`}
          record={editRow.record}
          classes={classSet.classes}
          onCancel={() => dispatch(editClosed())}
          onSave={(boxes) => dispatch(saveLabel(editRow.name, boxes))}
          onSaveAndMove={(boxes, to) => dispatch(saveAndMove(editRow.name, boxes, to))}
          onEditImage={(boxes, edit) => dispatch(editImageOf(editRow.name, boxes, edit))}
        />
      )}
      {createOpen && <CreateDatabaseDialog onClose={() => setCreateOpen(false)} />}
      <span hidden data-testid="position">{position}</span>
    </ScreenRoot>
  )
}
