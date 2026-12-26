import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toImageUrl } from '../../shared/imageUrl'
import { makeDatasetRoot } from '../services/testSupport'
import { createImageHandler } from './imageHandler'

let root: string
beforeEach(() => {
  root = makeDatasetRoot()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('createImageHandler', () => {
  it('serves an image with the CORS header the crop preview needs to read its pixels', async () => {
    const res = await createImageHandler(() => root)(new Request(toImageUrl(join(root, 'images', 'a.jpg'), 3)))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('img-a')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })

  it('refuses anything else, without that header', async () => {
    const res = await createImageHandler(() => root)(new Request(toImageUrl(join(root, 'compare_results.db'))))
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})
