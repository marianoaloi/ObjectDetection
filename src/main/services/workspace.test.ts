import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PathApprovals } from './approvals'
import { appendJournal, newEntry, readJournal } from './journal'
import { makeDatasetRoot, makeTempDir } from './testSupport'
import { Workspace } from './workspace'

let root: string
let userData: string
let approvals: PathApprovals
let ws: Workspace

async function fresh(): Promise<Workspace> {
  const w = new Workspace(approvals)
  await w.openDataset({ root })
  return w
}

beforeEach(async () => {
  root = makeDatasetRoot()
  userData = makeTempDir('objdet-ud-')
  approvals = await PathApprovals.load(join(userData, 'approvals.json'))
  await approvals.approve(root)
  ws = await fresh()
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

describe('openDataset', () => {
  it('builds records with GT from disk and predictions by conf desc', async () => {
    const snap = await new Workspace(approvals).openDataset({ root })
    expect(snap.images.map((i) => i.name)).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
    const a = snap.images[0]
    expect(a.gt).toHaveLength(1)
    expect(a.preds.map((p) => p.conf)).toEqual([0.9, 0.5])
    expect(snap.images[2].labelPath).toBeNull()
    expect(snap.classSet.classes.map((c) => c.name)).toEqual(['peito', 'buceta', 'cu'])
  })

  it('never repeats a record version when opened again, so the page cannot show a cached old image', async () => {
    const seen = [0]
    for (let n = 0; n < 2; n += 1) {
      seen.push((await ws.saveLabel({ name: 'a.jpg', gt: [{ id: 'g', classId: n, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }] })).version)
      const snap = await ws.openDataset({ root })
      expect(new Set(snap.images.map((i) => i.version)).size).toBe(1)
      seen.push(snap.images[0].version)
    }
    expect(seen).toEqual([0, 1, 2, 3, 4])
  })

  it('refuses a root that was not approved', async () => {
    const other = makeDatasetRoot()
    await expect(new Workspace(approvals).openDataset({ root: other })).rejects.toThrow(/not chosen in a file picker/)
    rmSync(other, { recursive: true, force: true })
  })

  it('scans splits, warns about duplicates and extras', async () => {
    await ws.moveImage({ name: 'a.jpg', to: 'train' })
    writeFileSync(join(root, 'images', 'a.jpg'), 'dup')
    writeFileSync(join(root, 'images', 'extra.jpg'), 'x')
    const snap = await new Workspace(approvals).openDataset({ root })
    const a = snap.images.find((i) => i.name === 'a.jpg')
    expect(a?.split).toBe('pending')
    expect(snap.warnings.join('\n')).toMatch(/exists in both pending and train/)
    expect(snap.images.find((i) => i.name === 'extra.jpg')?.preds).toEqual([])
  })
})

describe('move / label / undo', () => {
  it('moves, bumps version, journals', async () => {
    const rec = await ws.moveImage({ name: 'b.jpg', to: 'R' })
    expect(rec.split).toBe('R')
    expect(rec.version).toBe(1)
    expect(rec.gt).toHaveLength(2)
    expect(existsSync(join(root, 'tmp/R/labels/b.txt'))).toBe(true)
    expect((await readJournal(root)).map((e) => e.kind)).toEqual(['move'])
  })

  it('saves a label atomically and undoes it (also after reopen)', async () => {
    const rec = await ws.saveLabel({ name: 'c.jpg', gt: [{ id: 'n', classId: 2, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }] })
    expect(readFileSync(join(root, 'labels/c.txt'), 'utf8')).toBe('2 0.500000 0.500000 0.100000 0.100000\n')
    expect(rec.version).toBe(1)
    const reopened = await fresh()
    const res = await reopened.undo()
    expect(res.undone?.kind).toBe('label')
    expect(existsSync(join(root, 'labels/c.txt'))).toBe(false)
    expect(res.record?.labelPath).toBeNull()
    expect((await reopened.undo()).undone).toBeNull()
  })

  it('undoes a move across a restart', async () => {
    await ws.moveImage({ name: 'a.jpg', to: 'test' })
    const res = await (await fresh()).undo()
    expect(res.record?.split).toBe('pending')
    expect(existsSync(join(root, 'labels/a.txt'))).toBe(true)
  })

  it('refuses label undo when the file changed', async () => {
    await ws.saveLabel({ name: 'a.jpg', gt: [] })
    writeFileSync(join(root, 'labels/a.txt'), '0 0.1 0.1 0.1 0.1\n')
    await expect(ws.undo()).rejects.toThrow(/changed since/)
  })

  it('refuses move undo when the original is occupied', async () => {
    await ws.moveImage({ name: 'a.jpg', to: 'train' })
    writeFileSync(join(root, 'images/a.jpg'), 'squatter')
    await expect(ws.undo()).rejects.toThrow(/already exists/)
    expect(readFileSync(join(root, 'images/a.jpg'), 'utf8')).toBe('squatter')
  })

  it('ignores absolute paths and names in a forged journal entry', async () => {
    const victim = join(root, 'victim.txt')
    writeFileSync(victim, 'keep')
    await appendJournal(root, newEntry({
      kind: 'label', name: 'a.jpg', labelPath: victim, before: 'pwned', after: readFileSync(victim, 'utf8')
    }))
    await expect(ws.undo()).rejects.toThrow()
    expect(readFileSync(victim, 'utf8')).toBe('keep')
    await appendJournal(root, newEntry({ kind: 'move', name: '..\\..\\evil.jpg', from: 'pending', to: 'train', files: [] }))
    await expect(ws.undo()).rejects.toThrow(/corrupt|Unknown/)
  })

  it('rejects out-of-range class ids', async () => {
    await expect(ws.saveLabel({ name: 'a.jpg', gt: [{ id: 'n', classId: 9, x: 0, y: 0, w: 0, h: 0 }] })).rejects.toThrow(/outside/)
  })
})

describe('serial queue', () => {
  it('two concurrent moves of the same image: one moves, the other is a no-op', async () => {
    const [x, y] = await Promise.all([ws.moveImage({ name: 'a.jpg', to: 'train' }), ws.moveImage({ name: 'a.jpg', to: 'train' })])
    expect(x.split).toBe('train')
    expect(y.split).toBe('train')
    expect(existsSync(join(root, 'tmp/train/images/a.jpg'))).toBe(true)
    expect(existsSync(join(root, 'tmp/train/labels/a.txt'))).toBe(true)
    expect(existsSync(join(root, 'images/a.jpg'))).toBe(false)
    expect((await readJournal(root)).filter((e) => e.kind === 'move')).toHaveLength(1)
  })

  it('conflicting concurrent moves end in a consistent place and a failure does not break the chain', async () => {
    const results = await Promise.allSettled([
      ws.moveImage({ name: 'b.jpg', to: 'R' }),
      ws.moveImage({ name: 'b.jpg', to: 'test' }),
      ws.moveImage({ name: 'nope.jpg', to: 'test' }),
      ws.undo()
    ])
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected', 'fulfilled'])
    expect(existsSync(join(root, 'tmp/R/images/b.jpg'))).toBe(true)
    expect(existsSync(join(root, 'tmp/test/images/b.jpg'))).toBe(false)
    expect(existsSync(join(root, 'images/b.jpg'))).toBe(false)
  })
})
