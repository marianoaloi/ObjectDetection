/** Side effects of the review screen: every disk change goes through window.api (main does it). */
import type { GtBox, ImageEdit, Split } from '@shared/domain'
import type { CreateDatabaseResult, OpenDatasetRequest } from '@shared/ipc'
import type { AppDispatch, RootState } from '../../store/store'
import { datasetFailed, datasetLoaded, datasetLoading, recordUpdated } from '../dataset/datasetSlice'
import { errorMessage, toastPushed } from '../notifications/notificationsSlice'
import { clampPosition } from './filtering'
import { sanitizeFilters } from './filters'
import {
  busyChanged,
  editClosed,
  filtersReplaced,
  panelCountSet,
  positionSet
} from './reviewSlice'
import { selectCurrentRow, selectFilteredRows } from './selectors'

export type AppThunk<R = void> = (dispatch: AppDispatch, getState: () => RootState) => Promise<R> | R

const FILE_FILTERS = {
  maloi: [{ name: 'Class set (.maloi)', extensions: ['maloi'] }],
  config: [{ name: 'Config (config.config)', extensions: ['config'] }]
}
export const CONFIG_FILTER = FILE_FILTERS.config

const toast = (severity: 'error' | 'info' | 'success' | 'warning', message: string) =>
  toastPushed({ severity, message })

/** Moves/saves run one at a time, each reading the "current" image when it actually starts. */
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job)
  queue = run.catch(() => undefined)
  return run
}

/** Select the image `name` if it is in the filtered list; true when found. */
export const jumpToName =
  (name: string): AppThunk<boolean> =>
  (dispatch, getState) => {
    const index = selectFilteredRows(getState()).findIndex((row) => row.name === name)
    if (index < 0) return false
    dispatch(positionSet(index))
    return true
  }

export const goNext = (): AppThunk => (dispatch, getState) => {
  const state = getState()
  const length = selectFilteredRows(state).length
  dispatch(positionSet(clampPosition(state.review.position + 1, length)))
}

export const goPrev = (): AppThunk => (dispatch, getState) => {
  const state = getState()
  dispatch(positionSet(clampPosition(state.review.position - 1, selectFilteredRows(state).length)))
}

export const openDataset =
  (request: OpenDatasetRequest, resumeName: string | null = null): AppThunk =>
  async (dispatch) => {
    dispatch(datasetLoading())
    try {
      const snapshot = await window.api.openDataset(request)
      dispatch(datasetLoaded(snapshot))
      if (resumeName !== null) dispatch(jumpToName(resumeName))
      else dispatch(positionSet(0))
      if (snapshot.warnings.length > 0) {
        dispatch(toast('warning', `${String(snapshot.warnings.length)} warning(s): ${snapshot.warnings[0] ?? ''}`))
      }
    } catch (error: unknown) {
      dispatch(datasetFailed(errorMessage(error)))
      dispatch(toast('error', errorMessage(error)))
    }
  }

/** Request that re-opens the current dataset with some fields replaced. */
function reopenRequest(state: RootState, patch: Partial<OpenDatasetRequest>): OpenDatasetRequest | null {
  const d = state.dataset
  if (d.root === null) return null
  return {
    root: d.root,
    maloiPath: d.classSet?.maloiPath ?? null,
    configPath: d.classSet?.configPath ?? null,
    runId: d.runId,
    ...patch
  }
}

export const chooseDataset = (): AppThunk => async (dispatch) => {
  try {
    const root = await window.api.pickFolder('Open a dataset folder (compare_results.db, images/, labels/)')
    if (root !== null) await dispatch(openDataset({ root }))
  } catch (error: unknown) {
    dispatch(toast('error', errorMessage(error)))
  }
}

export const chooseClassFile =
  (kind: 'maloi' | 'config'): AppThunk =>
  async (dispatch, getState) => {
    try {
      const title = kind === 'maloi' ? 'Load .maloi' : 'Load config.config'
      const path = await window.api.pickFile(title, FILE_FILTERS[kind])
      if (path === null) return
      const request = reopenRequest(getState(), kind === 'maloi' ? { maloiPath: path } : { configPath: path })
      if (request === null) {
        dispatch(toast('info', 'Open a dataset first.'))
        return
      }
      await dispatch(openDataset(request, selectCurrentRow(getState())?.name ?? null))
    } catch (error: unknown) {
      dispatch(toast('error', errorMessage(error)))
    }
  }

/** Opens the run "Create database" just wrote, keeping the .maloi when it is the dataset already open. */
export const openCreated =
  (root: string, configPath: string, created: CreateDatabaseResult): AppThunk =>
  async (dispatch, getState) => {
    const { dataset } = getState()
    const maloiPath = dataset.root === root ? (dataset.classSet?.maloiPath ?? null) : null
    dispatch(toast('success', `Database created: ${String(created.nImages)} images compared.`))
    for (const warning of created.warnings) dispatch(toast('warning', warning))
    await dispatch(openDataset({ root, configPath, maloiPath, runId: created.runId }))
  }

/** After a change to image `name` (now at list position `was`): stay on it, or let the next take its place. */
function settle(name: string, was: number, advance: boolean): AppThunk {
  return (dispatch, getState) => {
    const list = selectFilteredRows(getState())
    const index = list.findIndex((row) => row.name === name)
    const target = index >= 0 ? (advance ? index + 1 : index) : was
    dispatch(positionSet(clampPosition(target, list.length)))
  }
}

/**
 * Moves image `name` (run inside the queue). When it is the current image the next one takes its
 * place; any other image (e.g. a second panel's, from the edit dialog) leaves the view where it is.
 */
async function moveOne(dispatch: AppDispatch, getState: () => RootState, name: string, to: Split): Promise<void> {
  const state = getState()
  const record = state.dataset.records[name]
  if (record === undefined || record.split === to) return
  const was = state.review.position
  const isCurrent = selectCurrentRow(state)?.name === name
  dispatch(busyChanged(1))
  try {
    const moved = await window.api.moveImage({ name, to })
    dispatch(recordUpdated(moved))
    if (isCurrent) dispatch(settle(name, was, true))
    else dispatch(positionSet(clampPosition(was, selectFilteredRows(getState()).length)))
  } catch (error: unknown) {
    dispatch(toast('error', errorMessage(error)))
  } finally {
    dispatch(busyChanged(-1))
  }
}

export const moveCurrent =
  (to: Split): AppThunk<Promise<void>> =>
  (dispatch, getState) =>
    enqueue(async () => {
      const row = selectCurrentRow(getState())
      if (row !== null) await moveOne(dispatch, getState, row.name, to)
    })

/** Moves the image called `name`, whichever panel shows it. */
export const moveNamed =
  (name: string, to: Split): AppThunk<Promise<void>> =>
  (dispatch, getState) =>
    enqueue(() => moveOne(dispatch, getState, name, to))

export const saveLabel =
  (name: string, gt: GtBox[]): AppThunk<Promise<boolean>> =>
  (dispatch, getState) =>
    enqueue(async () => {
      const was = getState().review.position
      dispatch(busyChanged(1))
      try {
        const record = await window.api.saveLabel({ name, gt })
        dispatch(recordUpdated(record))
        dispatch(editClosed())
        dispatch(settle(name, was, false))
        return true
      } catch (error: unknown) {
        dispatch(toast('error', errorMessage(error)))
        return false
      } finally {
        dispatch(busyChanged(-1))
      }
    })

/**
 * Edit dialog Ctrl+X: save the label first when `gt` is not null (the dialog stays open), then crop /
 * adjust / rotate the image in place. The dialog stays open on the same image (re-keyed by the new
 * record version). True when everything was applied.
 */
export const editImageOf =
  (name: string, gt: GtBox[] | null, edit: ImageEdit): AppThunk<Promise<boolean>> =>
  (dispatch) =>
    enqueue(async () => {
      dispatch(busyChanged(1))
      try {
        if (gt !== null) dispatch(recordUpdated(await window.api.saveLabel({ name, gt })))
        dispatch(recordUpdated(await window.api.editImage({ name, edit })))
        return true
      } catch (error: unknown) {
        dispatch(toast('error', errorMessage(error)))
        return false
      } finally {
        dispatch(busyChanged(-1))
      }
    })

/**
 * Edit dialog F / Ctrl+D: save the label (`gt`, or null when unchanged), close the dialog, then move
 * the image. Nothing moves when the save fails: the dialog stays open with the error toast.
 */
export const saveAndMove =
  (name: string, gt: GtBox[] | null, to: Split): AppThunk<Promise<void>> =>
  async (dispatch) => {
    if (gt !== null) {
      const saved = await dispatch(saveLabel(name, gt))
      if (!saved) return
    } else {
      dispatch(editClosed())
    }
    await dispatch(moveNamed(name, to))
  }

export const undoLast = (): AppThunk<Promise<void>> => (dispatch) =>
  enqueue(async () => {
    try {
      const result = await window.api.undo()
      if (result.undone === null || result.record === null) {
        dispatch(toast('info', 'Nothing to undo.'))
        return
      }
      dispatch(recordUpdated(result.record))
      dispatch(jumpToName(result.record.name))
      const u = result.undone
      const what = u.kind === 'move' ? `move ${u.from ?? ''} -> ${u.to ?? ''}` : u.kind
      dispatch(toast('success', `Undone ${what}: ${u.name}`))
    } catch (error: unknown) {
      dispatch(toast('error', errorMessage(error)))
    }
  })

/** Resumes the last session: re-open the dataset, filters, panel count and the image. */
export const restoreSession = (): AppThunk => async (dispatch) => {
  try {
    const session = await window.api.loadSession()
    if (session === null || session.root === null) return
    dispatch(filtersReplaced(sanitizeFilters(session.filters)))
    dispatch(panelCountSet(session.panelCount))
    await dispatch(
      openDataset(
        {
          root: session.root,
          maloiPath: session.maloiPath,
          configPath: session.configPath,
          runId: session.runId
        },
        session.currentName
      )
    )
  } catch (error: unknown) {
    dispatch(toast('error', errorMessage(error)))
  }
}
