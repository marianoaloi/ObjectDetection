import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { ClassSet, DatasetSnapshot, ImageRecord, RunInfo } from '@shared/domain'

export type DatasetStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface DatasetState {
  status: DatasetStatus
  error: string | null
  root: string | null
  dbPath: string | null
  runs: RunInfo[]
  runId: number | null
  iouThr: number
  classSet: ClassSet | null
  warnings: string[]
  /** Image names in compare_results.db order. */
  order: string[]
  records: Record<string, ImageRecord>
}

export const initialDatasetState: DatasetState = {
  status: 'idle',
  error: null,
  root: null,
  dbPath: null,
  runs: [],
  runId: null,
  iouThr: 0.5,
  classSet: null,
  warnings: [],
  order: [],
  records: {}
}

const slice = createSlice({
  name: 'dataset',
  initialState: initialDatasetState,
  reducers: {
    datasetLoading(state) {
      state.status = 'loading'
      state.error = null
    },
    datasetLoaded(state, action: PayloadAction<DatasetSnapshot>) {
      const s = action.payload
      state.status = 'ready'
      state.error = null
      state.root = s.root
      state.dbPath = s.dbPath
      state.runs = s.runs
      state.runId = s.runId
      state.iouThr = s.iouThr
      state.classSet = s.classSet
      state.warnings = s.warnings
      state.order = s.images.map((image) => image.name)
      state.records = Object.fromEntries(s.images.map((image) => [image.name, image]))
    },
    datasetFailed(state, action: PayloadAction<string>) {
      // Keep whatever was open: a failed re-open must not lose the loaded dataset.
      state.status = state.root === null ? 'error' : 'ready'
      state.error = action.payload
    },
    recordUpdated(state, action: PayloadAction<ImageRecord>) {
      state.records[action.payload.name] = action.payload
    }
  }
})

export const { datasetLoading, datasetLoaded, datasetFailed, recordUpdated } = slice.actions
export default slice.reducer
