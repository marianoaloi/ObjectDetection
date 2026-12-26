import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { DEFAULT_FILTERS, type ReviewFilters } from './filters'

export interface ReviewState {
  filters: ReviewFilters
  /** Index of the current image in the filtered list; the panels show it and the next ones. */
  position: number
  activePanel: number
  panelCount: number
  hideTags: boolean
  showGt: boolean
  showPred: boolean
  editOpen: boolean
  /** The per-class analysis and the filter bar; hidden (the filters stay active) to give the images more room. */
  showStats: boolean
  /** Pending moves/saves in flight, to show progress. */
  busy: number
}

export const initialReviewState: ReviewState = {
  filters: DEFAULT_FILTERS,
  position: 0,
  activePanel: 0,
  panelCount: 2,
  hideTags: false,
  showGt: true,
  showPred: true,
  editOpen: false,
  showStats: true,
  busy: 0
}

const clampPanels = (n: number): number => Math.min(4, Math.max(1, Math.round(n)))

const slice = createSlice({
  name: 'review',
  initialState: initialReviewState,
  reducers: {
    filtersChanged(state, action: PayloadAction<Partial<ReviewFilters>>) {
      state.filters = { ...state.filters, ...action.payload }
      state.position = 0
      state.activePanel = 0
    },
    filtersReplaced(state, action: PayloadAction<ReviewFilters>) {
      state.filters = action.payload
    },
    positionSet(state, action: PayloadAction<number>) {
      state.position = Math.max(0, action.payload)
      state.activePanel = 0
    },
    activePanelSet(state, action: PayloadAction<number>) {
      state.activePanel = Math.max(0, action.payload)
    },
    panelCountSet(state, action: PayloadAction<number>) {
      state.panelCount = clampPanels(action.payload)
      state.activePanel = Math.min(state.activePanel, state.panelCount - 1)
    },
    hideTagsToggled(state) {
      state.hideTags = !state.hideTags
    },
    showGtSet(state, action: PayloadAction<boolean>) {
      state.showGt = action.payload
    },
    showPredSet(state, action: PayloadAction<boolean>) {
      state.showPred = action.payload
    },
    editOpened(state) {
      state.editOpen = true
    },
    editClosed(state) {
      state.editOpen = false
    },
    statsToggled(state) {
      state.showStats = !state.showStats
    },
    busyChanged(state, action: PayloadAction<1 | -1>) {
      state.busy = Math.max(0, state.busy + action.payload)
    }
  }
})

export const {
  filtersChanged,
  filtersReplaced,
  positionSet,
  activePanelSet,
  panelCountSet,
  hideTagsToggled,
  showGtSet,
  showPredSet,
  editOpened,
  editClosed,
  statsToggled,
  busyChanged
} = slice.actions
export default slice.reducer
