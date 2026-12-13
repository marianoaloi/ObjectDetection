import type { ObjDetApi } from '../shared/ipc'

declare global {
  interface Window {
    /** Exposed by src/preload/index.ts through contextBridge. */
    api: ObjDetApi
  }
}

export {}
