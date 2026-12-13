import { join } from 'node:path'
import { rmSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createImageHandler } from './imageHandler'
import { gateImagePath } from './imageGate'
import { toImageUrl } from '../../shared/imageUrl'
import { makeDatasetRoot } from '../services/testSupport'

const root = join(process.platform === 'win32' ? 'C:\\data' : '/data', 'xxx')

describe('gateImagePath', () => {
  it('accepts images in the image folders', () => {
    expect(gateImagePath(join(root, 'images', 'a.jpg'), root).ok).toBe(true)
    expect(gateImagePath(join(root, 'tmp', 'train', 'images', 'a.JPG'), root).ok).toBe(true)
    expect(gateImagePath(join(root, 'tmp', 'R', 'images', 'a.png'), root).ok).toBe(true)
  })
  it.each([
    ['dotdot', join(root, 'images', '..', '..', 'secret.jpg')],
    ['other root', join(root, '..', 'other', 'images', 'a.jpg')],
    ['non-image', join(root, 'images', 'a.txt')],
    ['db', join(root, 'compare_results.db')],
    ['label dir', join(root, 'labels', 'a.jpg')],
    ['journal dir', join(root, 'tmp', 'a.jpg')],
    ['nested', join(root, 'images', 'sub', 'a.jpg')],
    ['unc', '\\\\server\\share\\images\\a.jpg'],
    ['device', '\\\\?\\C:\\data\\xxx\\images\\a.jpg'],
    ['relative', 'images/a.jpg'],
    ['alternate data stream', join(root, 'images', 'a.txt:hidden.jpg')]
  ])('rejects %s', (_label, p) => {
    expect(gateImagePath(p, root).ok).toBe(false)
  })
  it('rejects null', () => expect(gateImagePath(null, root).ok).toBe(false))
})

describe('createImageHandler', () => {
  let dataset = ''
  afterEach(() => rmSync(dataset, { recursive: true, force: true }))
  it('serves an image with nosniff and rejects labels / no root', async () => {
    dataset = makeDatasetRoot()
    const handler = createImageHandler(() => dataset)
    const ok = await handler(new Request(toImageUrl(join(dataset, 'images', 'a.jpg'))))
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Content-Type')).toBe('image/jpeg')
    expect(ok.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await ok.text()).toBe('img-a')
    expect((await handler(new Request(toImageUrl(join(dataset, 'labels', 'a.txt'))))).status).toBe(403)
    expect((await handler(new Request(toImageUrl(join(dataset, 'images', 'zzz.jpg'))))).status).toBe(404)
    expect((await createImageHandler(() => null)(new Request(toImageUrl(join(dataset, 'images', 'a.jpg'))))).status).toBe(403)
  })
})
