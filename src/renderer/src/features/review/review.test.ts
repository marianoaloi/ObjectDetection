import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppStore } from '../../store/store'
import { gt, record, snapshot } from '../../testing/fixtures'
import { datasetLoaded } from '../dataset/datasetSlice'
import { clearImageRowCache } from './filtering'
import { DEFAULT_FILTERS, sanitizeFilters } from './filters'
import { editOpened, filtersChanged, panelCountSet } from './reviewSlice'
import {
  selectCurrentRow, selectCustomExpr, selectFilteredRows, selectStats, selectVisibleRows
} from './selectors'
import { buildSession, startSessionSaver } from './sessionSaver'
import { editImageOf, moveCurrent, moveNamed, restoreSession, saveAndMove, saveLabel, undoLast } from './thunks'

function loaded() {
  const store = createAppStore()
  store.dispatch(datasetLoaded(snapshot()))
  return store
}
const names = (store: ReturnType<typeof loaded>): string[] =>
  selectFilteredRows(store.getState()).map((r) => r.name)

beforeEach(() => clearImageRowCache())

describe('filters + sort', () => {
  it('defaults to the pending split', () => {
    expect(names(loaded())).toEqual(['a.jpg', 'b.jpg', 'd.jpg'])
  })
  it('filters by class and source, none, result and group', () => {
    const store = loaded()
    store.dispatch(filtersChanged({ split: 'all', classId: 1, classSource: 'pred' }))
    expect(names(store)).toEqual(['b.jpg'])
    store.dispatch(filtersChanged({ classId: 'none', classSource: 'gt' }))
    expect(names(store)).toEqual(['d.jpg'])
    store.dispatch(filtersChanged({ classId: null, result: 'missed' }))
    expect(names(store)).toEqual(['c.jpg'])
    store.dispatch(filtersChanged({ result: 'perfect', group: 'g01' }))
    expect(names(store)).toEqual(['a.jpg'])
  })
  it('applies a custom expression and ignores an invalid one', () => {
    const store = loaded()
    store.dispatch(filtersChanged({ split: 'all', customExpr: '!0' }))
    expect(names(store)).toEqual(['c.jpg', 'd.jpg'])
    store.dispatch(filtersChanged({ customExpr: '9 ||' }))
    expect(selectCustomExpr(store.getState()).error).not.toBeNull()
    expect(names(store)).toHaveLength(4)
  })
  it('sorts by score and errors', () => {
    const store = loaded()
    store.dispatch(filtersChanged({ split: 'all', sort: 'scoreAsc' }))
    expect(names(store).slice(0, 2)).toEqual(['b.jpg', 'c.jpg'])
    store.dispatch(filtersChanged({ sort: 'errorsDesc' }))
    expect(names(store)[0]).toBe('c.jpg')
  })
  it('stats describe the split, not the class filter', () => {
    const store = loaded()
    store.dispatch(filtersChanged({ classId: 0 }))
    expect(selectStats(store.getState()).totalImages).toBe(3)
  })
  it('shows the current image and the following ones', () => {
    const store = loaded()
    store.dispatch(panelCountSet(2))
    expect(selectVisibleRows(store.getState()).map((r) => r.name)).toEqual(['a.jpg', 'b.jpg'])
  })
  it('sanitizes stored filters', () => {
    expect(sanitizeFilters({ split: 'zzz', sort: 'name', classId: 3, result: 5 })).toEqual({
      ...DEFAULT_FILTERS, classId: 3
    })
  })
})

describe('thunks', () => {
  const api = () => window.api as unknown as Record<string, ReturnType<typeof vi.fn>>

  it('moves the current image; it leaves the pending list and the next takes its place', async () => {
    const store = loaded()
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await store.dispatch(moveCurrent('train'))
    expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'train' })
    expect(selectCurrentRow(store.getState())?.name).toBe('b.jpg')
  })
  it('advances by one when the image stays in the list', async () => {
    const store = loaded()
    store.dispatch(filtersChanged({ split: 'all' }))
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await store.dispatch(moveCurrent('train'))
    expect(selectCurrentRow(store.getState())?.name).toBe('b.jpg')
  })
  it('toasts the error and stays put when a move fails', async () => {
    const store = loaded()
    api().moveImage.mockRejectedValue(new Error('Cannot move: destination already exists'))
    await store.dispatch(moveCurrent('test'))
    expect(store.getState().notifications.queue[0]?.message).toContain('destination already exists')
    expect(selectCurrentRow(store.getState())?.name).toBe('a.jpg')
  })
  it('saves a label and undo jumps back to the image', async () => {
    const store = loaded()
    api().saveLabel.mockResolvedValue(record('a.jpg', 'pending', [], [], 1))
    expect(await store.dispatch(saveLabel('a.jpg', []))).toBe(true)
    expect(store.getState().dataset.records['a.jpg']?.version).toBe(1)
    api().undo.mockResolvedValue({
      undone: { id: '1', at: '', kind: 'label', name: 'a.jpg' },
      record: record('a.jpg', 'pending', [], [], 2)
    })
    store.dispatch(filtersChanged({ result: 'any' }))
    await store.dispatch(undoLast())
    expect(store.getState().dataset.records['a.jpg']?.version).toBe(2)
  })
  it('save + move: saves the edited label, closes the dialog, then moves that image', async () => {
    const store = loaded()
    store.dispatch(editOpened())
    const boxes = [gt('n1', 2, 0.4)]
    api().saveLabel.mockResolvedValue(record('a.jpg', 'pending', boxes, [], 1))
    api().moveImage.mockResolvedValue(record('a.jpg', 'test', boxes, [], 2))
    await store.dispatch(saveAndMove('a.jpg', boxes, 'test'))
    expect(api().saveLabel).toHaveBeenCalledWith({ name: 'a.jpg', gt: boxes })
    expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'test' })
    expect(api().saveLabel.mock.invocationCallOrder[0]).toBeLessThan(api().moveImage.mock.invocationCallOrder[0] ?? 0)
    expect(store.getState().review.editOpen).toBe(false)
    expect(selectCurrentRow(store.getState())?.name).toBe('b.jpg')
  })
  it('save + move: nothing moves when the save fails, and the dialog stays open', async () => {
    const store = loaded()
    store.dispatch(editOpened())
    api().saveLabel.mockRejectedValue(new Error('disk full'))
    await store.dispatch(saveAndMove('a.jpg', [], 'train'))
    expect(api().moveImage).not.toHaveBeenCalled()
    expect(store.getState().review.editOpen).toBe(true)
    expect(store.getState().notifications.queue[0]?.message).toContain('disk full')
  })
  it('save + move with an unchanged label only moves', async () => {
    const store = loaded()
    store.dispatch(editOpened())
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await store.dispatch(saveAndMove('a.jpg', null, 'train'))
    expect(api().saveLabel).not.toHaveBeenCalled()
    expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'train' })
    expect(store.getState().review.editOpen).toBe(false)
  })
  it('moving a second-panel image by name keeps the first panel where it is', async () => {
    const store = loaded()
    api().moveImage.mockResolvedValue(record('b.jpg', 'test', [], [], 1))
    await store.dispatch(moveNamed('b.jpg', 'test'))
    expect(api().moveImage).toHaveBeenCalledWith({ name: 'b.jpg', to: 'test' })
    expect(selectCurrentRow(store.getState())?.name).toBe('a.jpg')
    expect(names(store)).toEqual(['a.jpg', 'd.jpg'])
  })
  describe('editImageOf', () => {
    const CROP = { crop: { x: 1, y: 2, w: 30, h: 40 }, bright: null, contrast: null, transpose: null }

    it('saves the changed boxes first, then edits the image; the dialog stays open', async () => {
      const store = loaded()
      store.dispatch(editOpened())
      const boxes = [gt('n1', 2, 0.4)]
      api().saveLabel.mockResolvedValue(record('a.jpg', 'pending', boxes, [], 1))
      api().editImage.mockResolvedValue(record('a.jpg', 'pending', [gt('n1', 2, 0.6)], [], 2))
      expect(await store.dispatch(editImageOf('a.jpg', boxes, CROP))).toBe(true)
      expect(api().saveLabel).toHaveBeenCalledWith({ name: 'a.jpg', gt: boxes })
      expect(api().editImage).toHaveBeenCalledWith({ name: 'a.jpg', edit: CROP })
      expect(api().saveLabel.mock.invocationCallOrder[0]).toBeLessThan(api().editImage.mock.invocationCallOrder[0] ?? 0)
      const rec = store.getState().dataset.records['a.jpg']
      expect(rec?.version).toBe(2)
      expect(rec?.gt[0]?.x).toBe(0.6)
      expect(store.getState().review.editOpen).toBe(true)
      expect(store.getState().notifications.queue).toHaveLength(0)
    })
    it('does not save the label when the boxes are unchanged', async () => {
      const store = loaded()
      api().editImage.mockResolvedValue(record('a.jpg', 'pending', [], [], 1))
      expect(await store.dispatch(editImageOf('a.jpg', null, CROP))).toBe(true)
      expect(api().saveLabel).not.toHaveBeenCalled()
      expect(api().editImage).toHaveBeenCalledTimes(1)
      expect(store.getState().dataset.records['a.jpg']?.version).toBe(1)
    })
    it('toasts and returns false when the edit fails; the dialog stays open', async () => {
      const store = loaded()
      store.dispatch(editOpened())
      api().editImage.mockRejectedValue(new Error('The crop rectangle is outside the image.'))
      expect(await store.dispatch(editImageOf('a.jpg', null, CROP))).toBe(false)
      expect(store.getState().notifications.queue[0]?.message).toContain('outside the image')
      expect(store.getState().dataset.records['a.jpg']?.version).toBe(0)
      expect(store.getState().review.editOpen).toBe(true)
    })
    it('does not edit the image when saving the label fails', async () => {
      const store = loaded()
      api().saveLabel.mockRejectedValue(new Error('disk full'))
      expect(await store.dispatch(editImageOf('a.jpg', [gt('n1', 2, 0.4)], CROP))).toBe(false)
      expect(api().editImage).not.toHaveBeenCalled()
      expect(store.getState().notifications.queue[0]?.message).toContain('disk full')
    })
  })
  it('says so when there is nothing to undo', async () => {
    const store = loaded()
    await store.dispatch(undoLast())
    expect(store.getState().notifications.queue[0]?.message).toBe('Nothing to undo.')
  })
  it('restores a session: dataset, filters, panel count and current image', async () => {
    const store = createAppStore()
    api().loadSession.mockResolvedValue({
      root: 'C:\\ds', maloiPath: null, configPath: null, runId: 1, currentName: 'b.jpg',
      filters: { ...DEFAULT_FILTERS, split: 'all' }, panelCount: 3
    })
    api().openDataset.mockResolvedValue(snapshot())
    await store.dispatch(restoreSession())
    expect(selectCurrentRow(store.getState())?.name).toBe('b.jpg')
    expect(store.getState().review.panelCount).toBe(3)
  })
})

describe('session saver', () => {
  it('saves debounced, once per distinct state', async () => {
    vi.useFakeTimers()
    const store = loaded()
    const stop = startSessionSaver(store, 100)
    store.dispatch(filtersChanged({ sort: 'scoreAsc' }))
    store.dispatch(filtersChanged({ sort: 'name' }))
    await vi.advanceTimersByTimeAsync(150)
    const save = window.api.saveSession as unknown as ReturnType<typeof vi.fn>
    expect(save).toHaveBeenCalledTimes(1)
    expect(buildSession(store.getState())?.currentName).toBe('a.jpg')
    stop()
    vi.useRealTimers()
  })
})
