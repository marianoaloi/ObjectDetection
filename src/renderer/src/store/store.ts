import { combineReducers, configureStore } from '@reduxjs/toolkit'
import dataset from '../features/dataset/datasetSlice'
import notifications from '../features/notifications/notificationsSlice'
import review from '../features/review/reviewSlice'

const rootReducer = combineReducers({ dataset, review, notifications })

export type RootState = ReturnType<typeof rootReducer>

export function createAppStore(preloadedState?: Partial<RootState>) {
  return configureStore({
    reducer: rootReducer,
    ...(preloadedState === undefined ? {} : { preloadedState }),
    // The dataset holds thousands of records: dev-time deep checks would dominate every action.
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
  })
}

export type AppStore = ReturnType<typeof createAppStore>
export type AppDispatch = AppStore['dispatch']
export const store = createAppStore()
