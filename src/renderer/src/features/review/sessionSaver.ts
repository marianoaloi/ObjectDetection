/** Persists the session (dataset, filters, position) a moment after every relevant change. */
import type { SessionState } from '@shared/domain'
import type { AppStore, RootState } from '../../store/store'
import { selectCurrentRow } from './selectors'

export const SESSION_DEBOUNCE_MS = 500

export function buildSession(state: RootState): SessionState | null {
  const { dataset, review } = state
  if (dataset.root === null) return null
  return {
    root: dataset.root,
    maloiPath: dataset.classSet?.maloiPath ?? null,
    configPath: dataset.classSet?.configPath ?? null,
    runId: dataset.runId,
    currentName: selectCurrentRow(state)?.name ?? null,
    filters: review.filters,
    panelCount: review.panelCount
  }
}

/** Starts the saver; returns a function that stops it. */
export function startSessionSaver(store: AppStore, delayMs = SESSION_DEBOUNCE_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastSaved = ''
  const flush = (): void => {
    timer = null
    const session = buildSession(store.getState())
    if (session === null) return
    const signature = JSON.stringify(session)
    if (signature === lastSaved) return
    lastSaved = signature
    window.api.saveSession(session).catch(() => {
      lastSaved = ''
    })
  }
  const unsubscribe = store.subscribe(() => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(flush, delayMs)
  })
  return () => {
    unsubscribe()
    if (timer !== null) clearTimeout(timer)
  }
}
