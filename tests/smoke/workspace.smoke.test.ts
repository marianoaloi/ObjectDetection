/**
 * End-to-end smoke of the main-process services (Workspace + journal + mover + undo) on a temp
 * copy of the real dataset. No electron: Workspace is constructed directly with PathApprovals.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { DatasetSnapshot, ImageRecord, Split } from '../../src/shared/domain'
import { formatYoloLabel, parseYoloLabel } from '../../src/shared/core/yolo'
import { PathApprovals } from '../../src/main/services/approvals'
import { readJournal } from '../../src/main/services/journal'
import { Workspace } from '../../src/main/services/workspace'
import {
  FIXTURE_IMAGES,
  NO_LABEL_IMAGES,
  UNICODE_IMAGE,
  makeFixture,
  readDb,
  snapshotTree,
  sourceAvailable,
  type Fixture
} from './fixture'

type Dest = 'train' | 'R' | 'test'
const DESTS: readonly Dest[] = ['train', 'R', 'test']

let fx: Fixture
let userData: string
let approvals: PathApprovals

async function openWs(): Promise<{ ws: Workspace; snap: DatasetSnapshot }> {
  const ws = new Workspace(approvals)
  const snap = await ws.openDataset({ root: fx.root })
  return { ws, snap }
}

function rec(snap: DatasetSnapshot, name: string): ImageRecord {
  const found = snap.images.find((i) => i.name === name)
  if (!found) throw new Error(`no record ${name}`)
  return found
}

function read(path: string): string {
  return readFileSync(path, 'utf8')
}

/** Where the image file of `name` is on disk, across all splits. */
function splitsHolding(name: string): Split[] {
  const at: Split[] = []
  if (existsSync(fx.imagePath(name))) at.push('pending')
  for (const s of DESTS) if (existsSync(fx.splitImagePath(s, name))) at.push(s)
  return at
}

function labelSplitsHolding(name: string): Split[] {
  const at: Split[] = []
  if (existsSync(fx.labelPath(name))) at.push('pending')
  for (const s of DESTS) if (existsSync(fx.splitLabelPath(s, name))) at.push(s)
  return at
}

async function undoAll(ws: Workspace, max = 200): Promise<number> {
  for (let i = 0; i < max; i++) if ((await ws.undo()).undone === null) return i
  throw new Error('undo did not converge')
}

describe.skipIf(!sourceAvailable)('workspace smoke (temp copy of the real dataset)', () => {
  beforeEach(async () => {
    fx = makeFixture()
    userData = mkdtempSync(join(tmpdir(), 'objdet-smoke-ud-'))
    approvals = await PathApprovals.load(join(userData, 'approvals.json'))
    await approvals.approve(fx.root)
  })
  afterEach(() => {
    fx.dispose()
    rmSync(userData, { recursive: true, force: true })
  })

  it('opens the dataset: one pending record per DB image, GT from disk, preds from the DB', async () => {
    const { snap } = await openWs()
    const db = readDb(fx.dbPath)
    expect(snap.root).toBe(fx.root)
    expect(snap.runs.map((r) => [r.id, r.iouThr, r.nImages])).toEqual([[1, 0.5, FIXTURE_IMAGES.length]])
    expect(snap.runId).toBe(1)
    expect(snap.iouThr).toBe(0.5)
    expect(snap.warnings).toEqual([])
    expect(snap.images.map((i) => i.name)).toEqual(db.images.map((i) => i.image))
    for (const row of db.images) {
      const r = rec(snap, row.image)
      expect(r.split, row.image).toBe('pending')
      expect(r.imagePath).toBe(fx.imagePath(row.image))
      expect(r.labelPath).toBe(row.has_label ? fx.labelPath(row.image) : null)
      expect(r.gt, row.image).toHaveLength(row.n_gt)
      expect(r.preds, row.image).toHaveLength(row.n_pred)
      const confs = r.preds.map((p) => p.conf)
      expect(confs).toEqual([...confs].sort((a, b) => b - a))
      expect(r.version).toBe(0)
    }
    for (const [id, name] of db.classNames) expect(snap.classSet.classes[id]?.name).toBe(name)
    expect(snap.classSet.maloiPath).toBeNull()
  })

  it('opens the untrimmed DB copy: missing images are listed with no path and cannot be moved', async () => {
    fx.dispose()
    fx = makeFixture({ trimDb: false })
    await approvals.approve(fx.root)
    const { ws, snap } = await openWs()
    const db = readDb(fx.dbPath)
    expect(snap.images).toHaveLength(db.images.length)
    expect(snap.images.filter((i) => i.imagePath !== null).map((i) => i.name).sort()).toEqual([...FIXTURE_IMAGES].sort())
    expect(snap.warnings.join('\n')).toMatch(/not found on disk/)
    const missing = snap.images.find((i) => i.imagePath === null)!
    await expect(ws.moveImage({ name: missing.name, to: 'train' })).rejects.toThrow(/not found on disk/)
  })

  it('refuses a root that was never approved, and approvals persist across a reload', async () => {
    const other = await PathApprovals.load(join(userData, 'other.json'))
    await expect(new Workspace(other).openDataset({ root: fx.root })).rejects.toThrow(/not chosen in a file picker/)
    const reloaded = await PathApprovals.load(join(userData, 'approvals.json'))
    expect(reloaded.isApproved(fx.root)).toBe(true)
  })

  it('moves to train, R and test: image and label land together, a no-label image moves alone', async () => {
    const { ws, snap } = await openWs()
    const cases: Array<[string, Dest]> = [
      ['01811.jpg', 'train'],
      ['00000.jpg', 'R'], // no label
      [UNICODE_IMAGE, 'test']
    ]
    for (const [name, to] of cases) {
      const before = rec(snap, name)
      const imageBytes = readFileSync(fx.imagePath(name))
      const labelText = before.labelPath ? read(before.labelPath) : null
      const moved = await ws.moveImage({ name, to })
      expect(moved.split).toBe(to)
      expect(moved.imagePath).toBe(fx.splitImagePath(to, name))
      expect(readFileSync(fx.splitImagePath(to, name)).equals(imageBytes)).toBe(true)
      expect(splitsHolding(name)).toEqual([to])
      if (labelText === null) {
        expect(moved.labelPath).toBeNull()
        expect(labelSplitsHolding(name)).toEqual([])
      } else {
        expect(moved.labelPath).toBe(fx.splitLabelPath(to, name))
        expect(read(fx.splitLabelPath(to, name))).toBe(labelText)
        expect(labelSplitsHolding(name)).toEqual([to])
      }
      expect(moved.gt).toEqual(before.gt)
      expect(moved.preds).toEqual(before.preds)
      expect(moved.version).toBe(before.version + 1)
    }
    // between splits, and back to pending
    expect((await ws.moveImage({ name: '01811.jpg', to: 'test' })).split).toBe('test')
    expect((await ws.moveImage({ name: '01811.jpg', to: 'pending' })).split).toBe('pending')
    expect(splitsHolding('01811.jpg')).toEqual(['pending'])
    expect(labelSplitsHolding('01811.jpg')).toEqual(['pending'])
    const journal = await readJournal(fx.root)
    expect(journal.map((e) => [e.kind, e.name, e.from, e.to, e.files?.length])).toEqual([
      ['move', '01811.jpg', 'pending', 'train', 2],
      ['move', '00000.jpg', 'pending', 'R', 1],
      ['move', UNICODE_IMAGE, 'pending', 'test', 2],
      ['move', '01811.jpg', 'train', 'test', 2],
      ['move', '01811.jpg', 'test', 'pending', 2]
    ])
  })

  it('moving to the split an image is already in is a no-op (no journal entry)', async () => {
    const { ws, snap } = await openWs()
    const same = await ws.moveImage({ name: '00287.jpg', to: 'pending' })
    expect(same).toEqual(rec(snap, '00287.jpg'))
    expect(await readJournal(fx.root)).toEqual([])
  })

  it('never overwrites: an occupied image or label destination refuses and changes nothing', async () => {
    const { ws } = await openWs()
    mkdirSync(dirname(fx.splitImagePath('train', '01551.jpg')), { recursive: true })
    writeFileSync(fx.splitImagePath('train', '01551.jpg'), 'squatter')
    mkdirSync(dirname(fx.splitLabelPath('R', '00287.jpg')), { recursive: true })
    writeFileSync(fx.splitLabelPath('R', '00287.jpg'), 'squatter-label')
    const before = snapshotTree(fx.root)

    await expect(ws.moveImage({ name: '01551.jpg', to: 'train' })).rejects.toThrow(/already exists/)
    await expect(ws.moveImage({ name: '00287.jpg', to: 'R' })).rejects.toThrow(/already exists/)
    expect(snapshotTree(fx.root)).toEqual(before)
    expect(await readJournal(fx.root)).toEqual([])
    // the records did not change either: a retry to a free split still works
    expect((await ws.moveImage({ name: '01551.jpg', to: 'test' })).split).toBe('test')
  })

  it('a no-label image does not adopt a stale label already sitting in the destination', async () => {
    const { ws } = await openWs()
    const stale = fx.splitLabelPath('test', '00001.jpg')
    mkdirSync(dirname(stale), { recursive: true })
    writeFileSync(stale, '3 0.5 0.5 0.1 0.1\n')
    const before = snapshotTree(fx.root)
    await expect(ws.moveImage({ name: '00001.jpg', to: 'test' })).rejects.toThrow(/already exists/)
    expect(snapshotTree(fx.root)).toEqual(before)
  })

  it('undoes each move (latest first): files go back exactly, then nothing is left to undo', async () => {
    const { ws } = await openWs()
    const initial = snapshotTree(fx.root)
    await ws.moveImage({ name: '01811.jpg', to: 'train' })
    await ws.moveImage({ name: '00000.jpg', to: 'R' })
    await ws.moveImage({ name: UNICODE_IMAGE, to: 'test' })
    const order: string[] = []
    for (let i = 0; i < 3; i++) {
      const res = await ws.undo()
      order.push(res.undone!.name)
      expect(res.record?.split).toBe('pending')
      expect(res.record?.imagePath).toBe(fx.imagePath(res.undone!.name))
    }
    expect(order).toEqual([UNICODE_IMAGE, '00000.jpg', '01811.jpg'])
    expect(await ws.undo()).toEqual({ undone: null, record: null })
    expect(snapshotTree(fx.root)).toEqual(initial)
    const journal = await readJournal(fx.root)
    const undos = journal.filter((e) => e.kind === 'undo').map((e) => e.undoes)
    expect(undos).toEqual(journal.filter((e) => e.kind === 'move').map((e) => e.id).reverse())
  })

  it('saves a re-classed label atomically and undo restores the exact original text', async () => {
    const { ws, snap } = await openWs()
    const name = '01548.jpg'
    const original = read(fx.labelPath(name))
    const gt = rec(snap, name).gt.map((b, i) => (i === 0 ? { ...b, classId: 3 } : b))
    const saved = await ws.saveLabel({ name, gt })
    expect(read(fx.labelPath(name))).toBe(formatYoloLabel(gt))
    expect(saved.gt.map((b) => b.classId)).toEqual(gt.map((b) => b.classId))
    expect(saved.version).toBe(1)
    expect(readdirSync(join(fx.root, 'labels')).filter((f) => !f.endsWith('.txt'))).toEqual([])
    const [entry] = await readJournal(fx.root)
    expect(entry).toMatchObject({ kind: 'label', name, before: original, after: formatYoloLabel(gt) })

    const res = await ws.undo()
    expect(res.undone?.id).toBe(entry.id)
    expect(read(fx.labelPath(name))).toBe(original)
    expect(res.record?.gt).toEqual(parseYoloLabel(original).boxes)
  })

  it('saving identical boxes is a no-op; a label for a no-label image is created then removed by undo', async () => {
    const { ws, snap } = await openWs()
    await ws.saveLabel({ name: '01548.jpg', gt: rec(snap, '01548.jpg').gt })
    expect(await readJournal(fx.root)).toEqual([])

    const box = { id: 'n', classId: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.3 }
    const created = await ws.saveLabel({ name: '00000.jpg', gt: [box] })
    expect(created.labelPath).toBe(fx.labelPath('00000.jpg'))
    expect(read(fx.labelPath('00000.jpg'))).toBe('1 0.500000 0.500000 0.200000 0.300000\n')
    const res = await ws.undo()
    expect(res.record?.labelPath).toBeNull()
    expect(existsSync(fx.labelPath('00000.jpg'))).toBe(false)
  })

  it('edits the label in the split the image is in now, and undoes edit then move', async () => {
    const { ws, snap } = await openWs()
    const name = '02092.jpg'
    const initial = snapshotTree(fx.root)
    await ws.moveImage({ name, to: 'train' })
    const gt = rec(snap, name).gt.slice(1)
    const saved = await ws.saveLabel({ name, gt })
    expect(saved.labelPath).toBe(fx.splitLabelPath('train', name))
    expect(labelSplitsHolding(name)).toEqual(['train'])
    expect(read(fx.splitLabelPath('train', name))).toBe(formatYoloLabel(gt))
    expect((await ws.undo()).undone?.kind).toBe('label')
    expect((await ws.undo()).undone?.kind).toBe('move')
    expect(snapshotTree(fx.root)).toEqual(initial)
  })

  it('a journal that cannot be written reverts the move and the label edit (disk unchanged)', async () => {
    const { ws, snap } = await openWs()
    mkdirSync(fx.journalPath, { recursive: true }) // a directory where the journal file should be
    const before = snapshotTree(fx.root)
    await expect(ws.moveImage({ name: '01811.jpg', to: 'train' })).rejects.toThrow(/journal/i)
    await expect(ws.saveLabel({ name: '01548.jpg', gt: [] })).rejects.toThrow(/journal/i)
    await expect(ws.saveLabel({ name: '00000.jpg', gt: rec(snap, '01548.jpg').gt })).rejects.toThrow(/journal/i)
    expect(snapshotTree(fx.root)).toEqual(before)
    rmSync(fx.journalPath, { recursive: true })
    // the records were not changed by the failed attempts
    expect((await ws.moveImage({ name: '01811.jpg', to: 'train' })).labelPath).toBe(fx.splitLabelPath('train', '01811.jpg'))
  })

  it('the journal survives a re-open: a new instance sees the moves and undoes them', async () => {
    const initial = snapshotTree(fx.root)
    const first = await openWs()
    await first.ws.moveImage({ name: '00706.jpg', to: 'train' })
    await first.ws.saveLabel({ name: 'anna-boleyn_0039.jpg', gt: [] })
    await first.ws.moveImage({ name: '00001.jpg', to: 'test' })

    const second = await openWs()
    expect(rec(second.snap, '00706.jpg').split).toBe('train')
    expect(rec(second.snap, '00001.jpg').split).toBe('test')
    expect(rec(second.snap, 'anna-boleyn_0039.jpg').gt).toEqual([])
    expect((await second.ws.journal()).map((e) => e.kind)).toEqual(['move', 'label', 'move'])
    expect(await undoAll(second.ws)).toBe(3)
    expect(snapshotTree(fx.root)).toEqual(initial)

    const third = await openWs()
    expect(third.snap.images.every((i) => i.split === 'pending')).toBe(true)
    expect(await third.ws.undo()).toEqual({ undone: null, record: null })
    const lines = read(fx.journalPath).split('\n').filter((l) => l !== '')
    expect(lines).toHaveLength(6)
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow()
  })

  it('stays consistent under many interleaved moves, label edits and undos on the same images', async () => {
    const { ws } = await openWs()
    const initial = snapshotTree(fx.root)
    const names = ['02092.jpg', '00000.jpg']
    const targets: Split[] = ['train', 'R', 'test', 'pending', 'R', 'train', 'pending', 'test']
    const ops: Array<Promise<unknown>> = []
    for (let i = 0; i < 40; i++) {
      const name = names[i % 2]
      if (i % 3 === 0) ops.push(ws.moveImage({ name, to: targets[i % targets.length] }))
      else if (i % 3 === 1) {
        ops.push(ws.saveLabel({ name, gt: [{ id: `s${i}`, classId: 1, x: 0.5, y: 0.5, w: (i + 1) / 100, h: 0.2 }] }))
      } else ops.push(ws.undo())
    }
    const settled = await Promise.allSettled(ops)
    const failures = settled.flatMap((s) => (s.status === 'rejected' ? [String(s.reason)] : []))
    expect(failures).toEqual([])

    const fresh = await openWs()
    for (const name of names) {
      const r = rec(fresh.snap, name)
      expect(splitsHolding(name), name).toEqual([r.split])
      const labels = labelSplitsHolding(name)
      expect(labels.every((s) => s === r.split), `${name} labels in ${labels.join(',')}`).toBe(true)
      // the live instance agrees with the disk
      const live = await ws.moveImage({ name, to: r.split })
      expect([live.split, live.imagePath, live.labelPath, live.gt]).toEqual([r.split, r.imagePath, r.labelPath, r.gt])
    }
    await undoAll(ws)
    expect(snapshotTree(fx.root)).toEqual(initial)
  })
})
