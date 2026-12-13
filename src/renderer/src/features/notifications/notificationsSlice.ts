import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

export type ToastSeverity = 'error' | 'warning' | 'info' | 'success'

export interface Toast {
  id: number
  severity: ToastSeverity
  message: string
}

export interface NotificationsState {
  queue: Toast[]
  nextId: number
}

const initialState: NotificationsState = { queue: [], nextId: 1 }

/** "Error invoking remote method 'objdet:x': Error: msg" -> "msg" (what main actually said). */
export function cleanIpcMessage(raw: string): string {
  return raw
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^(?:\w*Error):\s*/, '')
    .trim()
}

export function errorMessage(error: unknown): string {
  return cleanIpcMessage(error instanceof Error ? error.message : String(error))
}

const slice = createSlice({
  name: 'notifications',
  initialState,
  reducers: {
    toastPushed(state, action: PayloadAction<{ severity: ToastSeverity; message: string }>) {
      state.queue.push({ id: state.nextId, ...action.payload })
      state.nextId += 1
    },
    toastDismissed(state, action: PayloadAction<number>) {
      state.queue = state.queue.filter((toast) => toast.id !== action.payload)
    }
  }
})

export const { toastPushed, toastDismissed } = slice.actions
export default slice.reducer
