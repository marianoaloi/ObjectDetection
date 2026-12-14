import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type ObjDetApi } from '../shared/ipc'

/** ipcRenderer.invoke prefixes errors with "Error invoking remote method 'x': Error: "; strip it. */
function clean(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  return new Error(message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
}

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T
  } catch (error) {
    throw clean(error)
  }
}

const api: ObjDetApi = {
  pickFolder: (title) => call(IPC_CHANNELS.pickFolder, title),
  pickFile: (title, filters) => call(IPC_CHANNELS.pickFile, title, filters),
  openDataset: (request) => call(IPC_CHANNELS.openDataset, request),
  moveImage: (request) => call(IPC_CHANNELS.moveImage, request),
  saveLabel: (request) => call(IPC_CHANNELS.saveLabel, request),
  editImage: (request) => call(IPC_CHANNELS.editImage, request),
  undo: () => call(IPC_CHANNELS.undo),
  journal: () => call(IPC_CHANNELS.journal),
  loadSession: () => call(IPC_CHANNELS.loadSession),
  saveSession: (state) => call(IPC_CHANNELS.saveSession, state)
}

contextBridge.exposeInMainWorld('api', api)
