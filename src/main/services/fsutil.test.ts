import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PathApprovals } from './approvals'
import { atomicWriteFile } from './fsutil'
import { isSafeImageName } from './names'
import { loadSession, saveSession } from './session'
import { makeTempDir } from './testSupport'

let dir: string
beforeEach(() => { dir = makeTempDir() })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('atomicWriteFile', () => {
  it('creates folders, replaces content, leaves no temp file', async () => {
    const path = join(dir, 'a/b/x.txt')
    await atomicWriteFile(path, 'one')
    await atomicWriteFile(path, 'two')
    expect(readFileSync(path, 'utf8')).toBe('two')
    expect(readdirSync(join(dir, 'a/b'))).toEqual(['x.txt'])
  })
})

describe('isSafeImageName', () => {
  it.each(['a.jpg', '00001 (1).jpg'])('accepts %s', (n) => expect(isSafeImageName(n)).toBe(true))
  it.each(['', 'a.jpg.', 'NUL.jpg', 'com1', '..', 'a/b.jpg', 'a\\b.jpg', 'C:x.jpg', 'a.jpg:s', 'a\0.jpg', '..a.jpg'])('rejects %j', (n) =>
    expect(isSafeImageName(n)).toBe(false))
})

describe('session and approvals', () => {
  it('round-trips a session and returns null for invalid files', async () => {
    expect(await loadSession(dir)).toBeNull()
    const state = { root: 'C:\\r', maloiPath: null, configPath: null, runId: 1, currentName: 'a.jpg', filters: { x: 1 }, panelCount: 2 }
    await saveSession(dir, state)
    expect(await loadSession(dir)).toEqual(state)
    writeFileSync(join(dir, 'session.json'), '{"root": 5}')
    expect(await loadSession(dir)).toBeNull()
  })

  it('persists approvals', async () => {
    const file = join(dir, 'approvals.json')
    const a = await PathApprovals.load(file)
    await a.approve(join(dir, 'x'))
    expect((await PathApprovals.load(file)).isApproved(join(dir, 'x'))).toBe(true)
    expect(existsSync(file)).toBe(true)
    expect(a.isApproved(join(dir, 'y'))).toBe(false)
  })
})

describe('moveFileNoOverwrite', () => {
  it('never replaces an existing destination', async () => {
    const { moveFileNoOverwrite } = await import('./fsutil')
    writeFileSync(join(dir, 'a'), 'src')
    writeFileSync(join(dir, 'b'), 'dst')
    await expect(moveFileNoOverwrite(join(dir, 'a'), join(dir, 'b'))).rejects.toThrow(/already exists/)
    expect(readFileSync(join(dir, 'b'), 'utf8')).toBe('dst')
    expect(readFileSync(join(dir, 'a'), 'utf8')).toBe('src')
    await moveFileNoOverwrite(join(dir, 'a'), join(dir, 'sub/c'))
    expect(readFileSync(join(dir, 'sub/c'), 'utf8')).toBe('src')
    expect(existsSync(join(dir, 'a'))).toBe(false)
  })
})
