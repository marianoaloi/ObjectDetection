// Vitest setup for the `renderer` project (jsdom): jest-dom matchers and a stubbed window.api.
import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'
import type { ObjDetApi } from '@shared/ipc'

export function createApiStub(): { [K in keyof ObjDetApi]: ReturnType<typeof vi.fn> } {
  return {
    pickFolder: vi.fn().mockResolvedValue(null),
    pickFile: vi.fn().mockResolvedValue(null),
    openDataset: vi.fn().mockRejectedValue(new Error('openDataset not stubbed')),
    moveImage: vi.fn().mockRejectedValue(new Error('moveImage not stubbed')),
    saveLabel: vi.fn().mockRejectedValue(new Error('saveLabel not stubbed')),
    editImage: vi.fn().mockRejectedValue(new Error('editImage not stubbed')),
    undo: vi.fn().mockResolvedValue({ undone: null, record: null }),
    journal: vi.fn().mockResolvedValue([]),
    readModelConfig: vi.fn().mockRejectedValue(new Error('readModelConfig not stubbed')),
    createDatabase: vi.fn().mockRejectedValue(new Error('createDatabase not stubbed')),
    cancelCreateDatabase: vi.fn().mockResolvedValue(undefined),
    onCreateProgress: vi.fn().mockReturnValue(() => undefined),
    loadSession: vi.fn().mockResolvedValue(null),
    saveSession: vi.fn().mockResolvedValue(undefined)
  }
}

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = createApiStub()
})
