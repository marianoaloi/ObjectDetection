import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Detection } from '../../shared/core/yoloDecode'
import type { CreateProgress } from '../../shared/ipc'
import { PathApprovals } from './approvals'
import { DatabaseCreator } from './createDatabase'
import type { Detector } from './detector'
import { appendJournal, newEntry } from './journal'
import { makeDatasetRoot, makeTempDir } from './testSupport'
import { Workspace } from './workspace'

let root: string
let other: string
let approvals: PathApprovals
let ws: Workspace
let configPath: string
let progress: CreateProgress[]

/** a.jpg: the right class; b.jpg: class 1 over the label's class 0; everything else: nothing. */
const FOUND: Record<string, Detection[]> = {
  'a.jpg': [{ classId: 1, conf: 0.9, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }],
  'b.jpg': [{ classId: 1, conf: 0.6, x: 0.4, y: 0.4, w: 0.1, h: 0.1 }]
}

function fakeDetector(onDetect: (name: string) => void = () => undefined, classes = 3): (path: string) => Promise<Detector> {
  let name = ''
  const queue: string[] = []
  return async () => ({
    prepare: async (path) => {
      queue.push(basename(path))
      return { tensor: new Float32Array(), letterbox: {} as never }
    },
    detect: async () => {
      name = queue.shift() ?? ''
      onDetect(name)
      return FOUND[name] ?? []
    },
    classCount: () => classes,
    dispose: async () => undefined
  })
}
const creator = (load = fakeDetector()): DatabaseCreator =>
  new DatabaseCreator({ approvals, onProgress: (p) => progress.push(p), exclusive: (t) => ws.exclusive(t), loadDetector: load })
const request = () => ({ root, configPath, conf: 0.25, iouThr: 0.5 })
function query<T>(sql: string): T[] {
  const db = new DatabaseSync(join(root, 'compare_results.db'), { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

beforeEach(async () => {
  root = makeDatasetRoot()
  other = makeTempDir('objdet-cfg-')
  approvals = await PathApprovals.load(join(other, 'approvals.json'))
  configPath = join(other, 'config.config')
  writeFileSync(join(other, 'best.onnx'), 'model')
  writeFileSync(configPath, JSON.stringify({
    classes: [{ id: 0, class: 'zero', key: 'S' }, { id: 1, class: 'one' }, { id: 2, class: 'two' }], onnxModel: 'best.onnx'
  }))
  await approvals.approve(root)
  await approvals.approve(configPath)
  ws = new Workspace(approvals)
  progress = []
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(other, { recursive: true, force: true })
})

describe('readConfig', () => {
  it('gives the class names and resolves the model next to the config', async () => {
    expect(await creator().readConfig(configPath)).toEqual({ classNames: ['zero', 'one', 'two'], modelPath: join(other, 'best.onnx') })
  })
  it('explains a config without a model, and a model that is not there', async () => {
    writeFileSync(configPath, JSON.stringify({ classes: [{ id: 0, class: 'zero' }] }))
    await expect(creator().readConfig(configPath)).rejects.toThrow(/no "onnxModel"/)
    writeFileSync(configPath, JSON.stringify({ classes: [{ id: 0, class: 'zero' }], onnxModel: 'gone.onnx' }))
    await expect(creator().readConfig(configPath)).rejects.toThrow(/not found.*gone\.onnx/)
  })
})

describe('create', () => {
  it('writes a new database that the app opens', async () => {
    rmSync(join(root, 'compare_results.db'))
    const made = await creator().create(request())
    expect(made).toEqual({ runId: 1, nImages: 3, warnings: [] })
    expect(query('SELECT image, result, gt_class, pred_class FROM boxes ORDER BY rowid')).toEqual([
      { image: 'a.jpg', result: 'correct', gt_class: 'one', pred_class: 'one' },
      { image: 'b.jpg', result: 'confused', gt_class: 'zero', pred_class: 'one' },
      { image: 'b.jpg', result: 'missed', gt_class: 'two', pred_class: null }
    ])
    expect(query('SELECT image, n_gt, n_pred, has_label FROM images')).toEqual([
      { image: 'a.jpg', n_gt: 1, n_pred: 1, has_label: 1 },
      { image: 'b.jpg', n_gt: 2, n_pred: 1, has_label: 1 },
      { image: 'c.jpg', n_gt: 0, n_pred: 0, has_label: 0 }
    ])
    expect(query('SELECT class, recall_pct FROM v_per_class ORDER BY class')).toEqual([
      { class: 'one', recall_pct: 100 }, { class: 'two', recall_pct: 0 }, { class: 'zero', recall_pct: 0 }
    ])
    expect(progress.at(-1)).toEqual({ done: 3, total: 3 })
    const snap = await ws.openDataset({ root, configPath })
    expect(snap.images.map((i) => i.preds.length)).toEqual([1, 1, 0])
    expect(snap.classSet.classes).toEqual([{ id: 0, name: 'zero', key: 'S' }, { id: 1, name: 'one' }, { id: 2, name: 'two' }])
  })

  it('adds a run to an existing database, keeps the old one, and covers sorted images too', async () => {
    await ws.openDataset({ root })
    await ws.moveImage({ name: 'a.jpg', to: 'train' })
    const made = await creator().create(request())
    expect(made).toMatchObject({ runId: 2, nImages: 3 })
    expect(query('SELECT id, n_images FROM runs')).toEqual([{ id: 1, n_images: 3 }, { id: 2, n_images: 3 }])
    expect(query("SELECT result FROM boxes WHERE run_id = 2 AND image = 'a.jpg'")).toEqual([{ result: 'correct' }])
  })

  it('a cancelled run writes nothing', async () => {
    const before = readFileSync(join(root, 'compare_results.db'))
    const c: DatabaseCreator = creator(fakeDetector((name) => { if (name === 'b.jpg') c.cancel() }))
    expect(await c.create(request())).toBeNull()
    expect(readFileSync(join(root, 'compare_results.db')).equals(before)).toBe(true)
  })

  it('skips an image that fails, and fails when none works', async () => {
    const some = await creator(fakeDetector((n) => { if (n === 'a.jpg') throw new Error('bad pixels') })).create(request())
    expect(some).toMatchObject({ nImages: 2, warnings: [expect.stringMatching(/1 image.*a\.jpg: bad pixels/)] })
    rmSync(join(root, 'compare_results.db'))
    await expect(creator(fakeDetector(() => { throw new Error('no memory') })).create(request())).rejects.toThrow(/No image.*no memory/)
    expect(existsSync(join(root, 'compare_results.db'))).toBe(false)
  })

  it('warns when the model and the config disagree on the classes', async () => {
    const made = await creator(fakeDetector(undefined, 11)).create(request())
    expect(made?.warnings).toEqual([expect.stringMatching(/11 classes but the config file has 3/)])
  })

  it('refuses unapproved paths, a folder without images and a file that is not a database', async () => {
    const plain = makeTempDir('objdet-plain-')
    await expect(creator().create({ ...request(), root: plain })).rejects.toThrow(/not chosen in a file picker/)
    await approvals.approve(plain)
    await expect(creator().create({ ...request(), root: plain })).rejects.toThrow(/No "images" folder/)
    mkdirSync(join(plain, 'images'))
    await expect(creator().create({ ...request(), root: plain })).rejects.toThrow(/No images found/)
    rmSync(plain, { recursive: true, force: true })
    writeFileSync(join(root, 'compare_results.db'), 'this is not a database, only some text that is long enough')
    await expect(creator().create(request())).rejects.toThrow(/not a readable database/)
  })
})

describe('image edits and runs', () => {
  const crop = { crop: { x: 0, y: 0, w: 50, h: 100 }, bright: null, contrast: null, transpose: null }
  it('a crop made before the run is not applied again to its predictions, and cannot be undone under it', async () => {
    const entry = newEntry({ kind: 'edit', name: 'a.jpg', edit: crop, size: { width: 100, height: 100 } })
    await appendJournal(root, { ...entry, at: new Date(Date.now() - 5000).toISOString() })
    await creator().create(request())
    const snap = await ws.openDataset({ root })
    expect(snap.images[0].preds).toMatchObject([{ x: 0.5, w: 0.2 }])
    await expect(ws.undo()).rejects.toThrow(/run was made after it/)
    // the older run did not see the crop: its predictions are still re-fitted
    const old = await ws.openDataset({ root, runId: 1 })
    expect(old.images[0].preds.some((p) => p.x === 0.5 && p.w === 0.2)).toBe(false)
  })
})
