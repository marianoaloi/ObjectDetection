/**
 * Security boundaries on a temp copy of the real dataset: the odimg: handler (path gate + realpath)
 * and the IPC zod schemas. Junctions/ADS need Windows + NTFS; those cases skip themselves elsewhere.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createImageHandler } from '../../src/main/protocol/imageHandler'
import { moveSchema, openDatasetSchema, saveLabelSchema } from '../../src/main/ipc/schemas'
import { PathApprovals } from '../../src/main/services/approvals'
import { Workspace } from '../../src/main/services/workspace'
import { toImageUrl } from '../../src/shared/imageUrl'
import { FIXTURE_IMAGES, UNICODE_IMAGE, makeFixture, readDb, sourceAvailable, type Fixture } from './fixture'

const SECRET = 'top secret outside the root'
const isWindows = process.platform === 'win32'

describe.skipIf(!sourceAvailable)('odimg: handler on the fixture', () => {
  let fx: Fixture
  let outside: string
  let userData: string
  let ws: Workspace
  let handler: (request: Request) => Promise<Response>
  const links: string[] = []

  const fetchPath = (path: string): Promise<Response> => handler(new Request(toImageUrl(path)))
  const fetchUrl = (url: string): Promise<Response> => handler(new Request(url))
  async function expectBlocked(path: string, label = path): Promise<void> {
    const reply = await fetchPath(path)
    expect(reply.status, label).toBeGreaterThanOrEqual(400)
    expect(await reply.text(), label).not.toContain(SECRET)
  }

  beforeAll(async () => {
    fx = makeFixture()
    outside = mkdtempSync(join(tmpdir(), 'objdet-smoke-outside-'))
    mkdirSync(join(outside, 'images'))
    writeFileSync(join(outside, 'secret.jpg'), SECRET)
    writeFileSync(join(outside, 'images', 'secret.jpg'), SECRET)
    writeFileSync(join(outside, 'compare_results.db'), SECRET)
    userData = mkdtempSync(join(tmpdir(), 'objdet-smoke-ud-'))
    const approvals = await PathApprovals.load(join(userData, 'approvals.json'))
    await approvals.approve(fx.root)
    ws = new Workspace(approvals)
    await ws.openDataset({ root: fx.root })
    handler = createImageHandler(() => ws.root)
  })
  afterAll(() => {
    for (const link of links) {
      try {
        unlinkSync(link)
      } catch {
        // already gone
      }
    }
    fx?.dispose()
    // removing the fixture must not have followed a junction into `outside`
    expect(readFileSync(join(outside, 'images', 'secret.jpg'), 'utf8')).toBe(SECRET)
    rmSync(outside, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })

  it('serves dataset images byte for byte (spaces and non-ASCII names too), with nosniff', async () => {
    for (const name of ['00000 (1).jpg', UNICODE_IMAGE]) {
      const reply = await fetchPath(fx.imagePath(name))
      expect(reply.status, name).toBe(200)
      expect(reply.headers.get('Content-Type')).toBe('image/jpeg')
      expect(reply.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(Buffer.from(await reply.arrayBuffer()).equals(readFileSync(fx.imagePath(name)))).toBe(true)
    }
  })

  it('follows a moved image to its split folder; the old path is gone', async () => {
    const moved = await ws.moveImage({ name: '00706.jpg', to: 'train' })
    try {
      expect((await fetchPath(fx.imagePath('00706.jpg'))).status).toBe(404)
      const reply = await fetchPath(moved.imagePath!)
      expect(reply.status).toBe(200)
      expect(Buffer.from(await reply.arrayBuffer()).equals(readFileSync(moved.imagePath!))).toBe(true)
    } finally {
      await ws.undo()
    }
  })

  it("rejects '..' traversal, other roots and files outside the image folders", async () => {
    await expectBlocked(join(fx.root, 'images', '..', '..', basename(outside), 'secret.jpg'), 'dotdot')
    await expectBlocked(join(outside, 'secret.jpg'), 'outside file')
    await expectBlocked(join(outside, 'images', 'secret.jpg'), 'other root images/')
    const encoded = `odimg://img/${encodeURIComponent(join(fx.root, 'images'))}%5C..%5C..%5C${encodeURIComponent(basename(outside))}%5Csecret.jpg`
    expect((await fetchUrl(encoded)).status).toBeGreaterThanOrEqual(400)
    const rawSlashes = `odimg://img/${join(fx.root, 'images').replaceAll('\\', '/')}/../../${basename(outside)}/secret.jpg`
    expect((await fetchUrl(rawSlashes)).status).toBeGreaterThanOrEqual(400)
  })

  it('rejects non-images and image names outside images/ inside the root', async () => {
    writeFileSync(join(fx.root, 'images', 'notes.txt'), SECRET)
    writeFileSync(join(fx.root, 'labels', 'fake.jpg'), SECRET)
    mkdirSync(join(fx.root, 'images', 'sub'), { recursive: true })
    writeFileSync(join(fx.root, 'images', 'sub', 'nested.jpg'), SECRET)
    mkdirSync(join(fx.root, 'tmp'), { recursive: true })
    writeFileSync(join(fx.root, 'tmp', 'loose.jpg'), SECRET)
    await expectBlocked(fx.dbPath, 'db')
    await expectBlocked(fx.labelPath('01548.jpg'), 'label')
    await expectBlocked(fx.journalPath, 'journal')
    await expectBlocked(join(fx.root, 'images', 'notes.txt'), 'txt in images/')
    await expectBlocked(join(fx.root, 'labels', 'fake.jpg'), 'jpg in labels/')
    await expectBlocked(join(fx.root, 'images', 'sub', 'nested.jpg'), 'nested')
    await expectBlocked(join(fx.root, 'tmp', 'loose.jpg'), 'tmp/')
    await expectBlocked(join(fx.root, 'images', '00000 (1).jpg.'), 'trailing dot')
  })

  it.skipIf(!isWindows)('rejects UNC, device-namespace and alternate-data-stream paths', async () => {
    const image = fx.imagePath('00000 (1).jpg')
    const unc = `\\\\localhost\\${image[0]}$${image.slice(2)}`
    expect((await fetchPath(unc)).status, 'unc').toBeGreaterThanOrEqual(400)
    expect((await fetchPath(`\\\\?\\${image}`)).status, 'device ?').toBeGreaterThanOrEqual(400)
    expect((await fetchPath(`\\\\.\\${image}`)).status, 'device .').toBeGreaterThanOrEqual(400)
    expect((await fetchPath(`${image}:x`)).status, 'a.jpg:x').toBeGreaterThanOrEqual(400)
    // An NTFS alternate stream named like an image, on an image and on a non-image file.
    let adsCreated = true
    try {
      writeFileSync(`${fx.imagePath('00196.jpg')}:hidden.jpg`, SECRET)
      writeFileSync(join(fx.root, 'images', 'plain.txt'), 'x')
      writeFileSync(`${join(fx.root, 'images', 'plain.txt')}:hidden.jpg`, SECRET)
    } catch {
      adsCreated = false
    }
    if (adsCreated) {
      await expectBlocked(`${fx.imagePath('00196.jpg')}:hidden.jpg`, 'ADS on image')
      await expectBlocked(`${join(fx.root, 'images', 'plain.txt')}:hidden.jpg`, 'ADS on txt')
    }
  })

  it.skipIf(!isWindows)('rejects junctions that lead out of the root (as a split folder and inside images/)', async () => {
    const splitImages = join(fx.root, 'tmp', 'test', 'images')
    mkdirSync(join(fx.root, 'tmp', 'test'), { recursive: true })
    symlinkSync(join(outside, 'images'), splitImages, 'junction')
    links.push(splitImages)
    await expectBlocked(join(splitImages, 'secret.jpg'), 'junction split folder')

    const escape = join(fx.root, 'images', 'escape')
    symlinkSync(outside, escape, 'junction')
    links.push(escape)
    await expectBlocked(join(escape, 'secret.jpg'), 'junction inside images/')
  })

  it('rejects a file symlink that points out of the root (when symlinks are allowed)', async () => {
    const link = join(fx.root, 'images', 'link.jpg')
    try {
      symlinkSync(join(outside, 'secret.jpg'), link, 'file')
    } catch {
      return // EPERM without Developer Mode / admin: nothing to probe
    }
    links.push(link)
    await expectBlocked(link, 'file symlink')
  })

  it.skipIf(!isWindows)('case variants never escape the root (served bytes are the real image or refused)', async () => {
    const real = readFileSync(fx.imagePath('00287.jpg'))
    for (const variant of [fx.imagePath('00287.jpg').toUpperCase(), fx.imagePath('00287.jpg').toLowerCase()]) {
      const reply = await fetchPath(variant)
      if (reply.status === 200) expect(Buffer.from(await reply.arrayBuffer()).equals(real), variant).toBe(true)
      else expect(reply.status, variant).toBeGreaterThanOrEqual(400)
    }
    await expectBlocked(join(fx.root, 'IMAGES', '..', '..', basename(outside).toUpperCase(), 'SECRET.JPG'), 'upper dotdot')
    await expectBlocked(join(fx.root.toUpperCase(), 'LABELS', 'FAKE.JPG'), 'upper labels')
  })

  it('rejects malformed URLs and serves nothing when no dataset is open', async () => {
    for (const url of [
      'odimg://img/',
      'odimg://img/relative.jpg',
      `odimg://other/${encodeURIComponent(fx.imagePath('00287.jpg'))}`,
      'odimg://img/%E0%A4%A',
      `file:///${fx.imagePath('00287.jpg')}`
    ]) {
      expect((await fetchUrl(url)).status, url).toBeGreaterThanOrEqual(400)
    }
    const closed = createImageHandler(() => null)
    expect((await closed(new Request(toImageUrl(fx.imagePath('00287.jpg'))))).status).toBe(403)
  })
})

describe('IPC request schemas', () => {
  const box = { id: 'b', classId: 1, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }

  it('moveSchema accepts every fixture name and split, and rejects path-like names', () => {
    for (const name of FIXTURE_IMAGES) {
      for (const to of ['pending', 'train', 'R', 'test']) expect(moveSchema.safeParse([{ name, to }]).success, name).toBe(true)
    }
    for (const name of ['..\\x.jpg', '../x.jpg', 'C:\\x.jpg', 'C:x.jpg', '/abs.jpg', 'a.jpg:x', '', ' a.jpg', 'a.jpg ', 'a\0.jpg', 'x'.repeat(300)]) {
      expect(moveSchema.safeParse([{ name, to: 'train' }]).success, JSON.stringify(name)).toBe(false)
    }
    expect(moveSchema.safeParse([{ name: 'a.jpg', to: 'tmp' }]).success).toBe(false)
    expect(moveSchema.safeParse([{ name: 'a.jpg', to: 'train' }, 'extra']).success).toBe(false)
  })

  it.skipIf(!sourceAvailable)('moveSchema accepts every image name of the full DB (else that image could never move)', () => {
    const fx = makeFixture({ trimDb: false })
    try {
      const names = readDb(fx.dbPath).images.map((i) => i.image)
      expect(names.length).toBeGreaterThan(FIXTURE_IMAGES.length)
      expect(names.filter((name) => !moveSchema.safeParse([{ name, to: 'train' }]).success)).toEqual([])
    } finally {
      fx.dispose()
    }
  })

  it('saveLabelSchema rejects NaN, Infinity, out-of-range coordinates, bad class ids and oversize input', () => {
    expect(saveLabelSchema.safeParse([{ name: 'a.jpg', gt: [box] }]).success).toBe(true)
    expect(saveLabelSchema.safeParse([{ name: 'a.jpg', gt: [] }]).success).toBe(true)
    const bad: Array<Partial<typeof box> | Record<string, unknown>> = [
      { x: Number.NaN },
      { y: Number.POSITIVE_INFINITY },
      { w: 1.0001 },
      { h: -0.1 },
      { classId: -1 },
      { classId: 1.5 },
      { classId: Number.NaN },
      { classId: '1' },
      { id: 'x'.repeat(101) }
    ]
    for (const patch of bad) {
      expect(saveLabelSchema.safeParse([{ name: 'a.jpg', gt: [{ ...box, ...patch }] }]).success, JSON.stringify(patch)).toBe(false)
    }
    expect(saveLabelSchema.safeParse([{ name: 'a.jpg', gt: Array.from({ length: 501 }, () => box) }]).success).toBe(false)
    expect(saveLabelSchema.safeParse([{ name: '..\\a.jpg', gt: [] }]).success).toBe(false)
  })

  it('openDatasetSchema rejects non-strings, oversize paths and fractional run ids', () => {
    expect(openDatasetSchema.safeParse([{ root: 'C:\\data' }]).success).toBe(true)
    expect(openDatasetSchema.safeParse([{ root: 42 }]).success).toBe(false)
    expect(openDatasetSchema.safeParse([{ root: '' }]).success).toBe(false)
    expect(openDatasetSchema.safeParse([{ root: `C:\\${'x'.repeat(2000)}` }]).success).toBe(false)
    expect(openDatasetSchema.safeParse([{ root: 'C:\\data', runId: 1.5 }]).success).toBe(false)
  })
})
