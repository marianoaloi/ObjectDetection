/**
 * Cross-device moves: moveFileNoOverwrite uses link()+unlink() (never rename, which replaces on
 * Windows). With link() failing EXDEV it must copy (COPYFILE_EXCL), fsync, verify the size and
 * unlink the source. Moves, their undo and a failed copy verification must all leave exact trees.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PathApprovals } from '../../src/main/services/approvals'
import { Workspace } from '../../src/main/services/workspace'
import { makeFixture, snapshotTree, sourceAvailable, type Fixture } from './fixture'

const control = vi.hoisted(() => ({
  /** link() throws EXDEV. */
  exdev: false,
  /** copyFile() leaves a truncated copy of files whose destination ends with this suffix. */
  truncateSuffix: null as string | null,
  links: 0,
  renames: 0
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const link: typeof actual.link = async (from, to) => {
    control.links += 1
    if (control.exdev) {
      throw Object.assign(new Error(`EXDEV: cross-device link not permitted, link '${String(from)}'`), { code: 'EXDEV' })
    }
    return actual.link(from, to)
  }
  const rename: typeof actual.rename = async (from, to) => {
    control.renames += 1
    return actual.rename(from, to)
  }
  const copyFile: typeof actual.copyFile = async (from, to, mode) => {
    await actual.copyFile(from, to, mode)
    if (control.truncateSuffix !== null && String(to).endsWith(control.truncateSuffix)) await actual.truncate(to, 1)
  }
  const patched = { link, rename, copyFile }
  return { ...actual, ...patched, default: { ...actual, ...patched } }
})

describe.skipIf(!sourceAvailable)('moves without rename, and across devices (link -> EXDEV)', () => {
  let fx: Fixture
  let userData: string
  let ws: Workspace

  beforeEach(async () => {
    fx = makeFixture()
    userData = mkdtempSync(join(tmpdir(), 'objdet-smoke-ud-'))
    const approvals = await PathApprovals.load(join(userData, 'approvals.json'))
    await approvals.approve(fx.root)
    ws = new Workspace(approvals)
    await ws.openDataset({ root: fx.root })
    Object.assign(control, { exdev: false, truncateSuffix: null, links: 0, renames: 0 })
  })
  afterEach(() => {
    Object.assign(control, { exdev: false, truncateSuffix: null })
    fx.dispose()
    rmSync(userData, { recursive: true, force: true })
  })

  it('a same-volume move links and unlinks; it never calls rename', async () => {
    await ws.moveImage({ name: '01811.jpg', to: 'train' })
    expect(control.links).toBe(2)
    expect(control.renames).toBe(0)
    expect(Object.keys(snapshotTree(fx.root)).filter((p) => p.includes('01811'))).toEqual([
      'tmp/train/images/01811.jpg',
      'tmp/train/labels/01811.txt'
    ])
  })

  it('EXDEV: copies, verifies and unlinks; image and label land byte for byte, and undo also works', async () => {
    const initial = snapshotTree(fx.root)
    const image = readFileSync(fx.imagePath('01811.jpg'))
    const label = readFileSync(fx.labelPath('01811.jpg'), 'utf8')
    control.exdev = true
    const moved = await ws.moveImage({ name: '01811.jpg', to: 'R' })
    expect(control.links).toBe(2)
    expect(control.renames).toBe(0)
    expect(moved.split).toBe('R')
    expect(readFileSync(fx.splitImagePath('R', '01811.jpg')).equals(image)).toBe(true)
    expect(readFileSync(fx.splitLabelPath('R', '01811.jpg'), 'utf8')).toBe(label)
    expect(Object.keys(snapshotTree(fx.root)).filter((p) => p.includes('01811'))).toEqual([
      'tmp/R/images/01811.jpg',
      'tmp/R/labels/01811.txt'
    ])
    expect((await ws.undo()).record?.split).toBe('pending')
    expect(snapshotTree(fx.root)).toEqual(initial)
  })

  it('EXDEV: an occupied destination still refuses before any copy', async () => {
    const squatter = fx.splitImagePath('test', '00446.jpg')
    mkdirSync(dirname(squatter), { recursive: true })
    writeFileSync(squatter, 'squatter')
    const before = snapshotTree(fx.root)
    control.exdev = true
    await expect(ws.moveImage({ name: '00446.jpg', to: 'test' })).rejects.toThrow(/already exists/)
    expect(snapshotTree(fx.root)).toEqual(before)
  })

  it('EXDEV: a label copy that fails verification rolls the image back; nothing changes on disk', async () => {
    const before = snapshotTree(fx.root)
    control.exdev = true
    control.truncateSuffix = '.txt'
    await expect(ws.moveImage({ name: '02092.jpg', to: 'train' })).rejects.toThrow(/verification failed/)
    expect(snapshotTree(fx.root)).toEqual(before)
    expect(await ws.journal()).toEqual([])
    control.truncateSuffix = null
    // the record was not changed: the same move now succeeds
    expect((await ws.moveImage({ name: '02092.jpg', to: 'train' })).split).toBe('train')
  })
})
