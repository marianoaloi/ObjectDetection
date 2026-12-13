import { appendFileSync, rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendJournal, journalPath, latestUndoable, newEntry, readJournal } from './journal'
import { makeTempDir } from './testSupport'

let root: string
beforeEach(() => { root = makeTempDir() })
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('journal', () => {
  it('appends and reads back in order', async () => {
    const a = newEntry({ kind: 'move', name: 'a.jpg', from: 'pending', to: 'train', files: [] })
    const b = newEntry({ kind: 'label', name: 'a.jpg', before: null, after: 'x\n' })
    await appendJournal(root, a)
    await appendJournal(root, b)
    expect(await readJournal(root)).toEqual([a, b])
  })

  it('returns [] when there is no journal', async () => {
    expect(await readJournal(root)).toEqual([])
  })

  it('tolerates a truncated last line and keeps appending cleanly', async () => {
    const a = newEntry({ kind: 'move', name: 'a.jpg', from: 'pending', to: 'R', files: [] })
    await appendJournal(root, a)
    appendFileSync(journalPath(root), '{"id":"zz","at":"2026')
    expect(await readJournal(root)).toEqual([a])
    const b = newEntry({ kind: 'undo', name: 'a.jpg', undoes: a.id })
    await appendJournal(root, b)
    expect(await readJournal(root)).toEqual([a, b])
  })

  it('latestUndoable skips reverted entries', () => {
    const a = newEntry({ kind: 'move', name: 'a.jpg' })
    const b = newEntry({ kind: 'move', name: 'b.jpg' })
    const u = newEntry({ kind: 'undo', name: 'b.jpg', undoes: b.id })
    expect(latestUndoable([a, b])).toBe(b)
    expect(latestUndoable([a, b, u])).toBe(a)
    expect(latestUndoable([a, b, u, newEntry({ kind: 'undo', name: 'a.jpg', undoes: a.id })])).toBeNull()
  })
})
