import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { moveImageFiles } from './mover'
import { makeDatasetRoot } from './testSupport'

let root: string
beforeEach(() => { root = makeDatasetRoot() })
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('moveImageFiles', () => {
  it('moves image and label together', async () => {
    const files = await moveImageFiles(root, 'a.jpg', 'pending', 'train', true)
    expect(files).toHaveLength(2)
    expect(readFileSync(join(root, 'tmp/train/images/a.jpg'), 'utf8')).toBe('img-a')
    expect(existsSync(join(root, 'tmp/train/labels/a.txt'))).toBe(true)
    expect(existsSync(join(root, 'images/a.jpg'))).toBe(false)
    expect(existsSync(join(root, 'labels/a.txt'))).toBe(false)
  })

  it('moves an image without label alone', async () => {
    const files = await moveImageFiles(root, 'c.jpg', 'pending', 'R', false)
    expect(files).toHaveLength(1)
    expect(existsSync(join(root, 'tmp/R/images/c.jpg'))).toBe(true)
  })

  it('refuses to overwrite and changes nothing', async () => {
    mkdirSync(join(root, 'tmp/test/labels'), { recursive: true })
    writeFileSync(join(root, 'tmp/test/labels/a.txt'), 'existing')
    await expect(moveImageFiles(root, 'a.jpg', 'pending', 'test', true)).rejects.toThrow(/already exists/)
    expect(existsSync(join(root, 'images/a.jpg'))).toBe(true)
    expect(existsSync(join(root, 'tmp/test/images/a.jpg'))).toBe(false)
    expect(readFileSync(join(root, 'tmp/test/labels/a.txt'), 'utf8')).toBe('existing')
  })

  it('moves the image back when the label move fails', async () => {
    rmSync(join(root, 'labels/a.txt'))
    await expect(moveImageFiles(root, 'a.jpg', 'pending', 'train', true)).rejects.toThrow(/not found/)
    expect(existsSync(join(root, 'images/a.jpg'))).toBe(true)
    expect(existsSync(join(root, 'tmp/train/images/a.jpg'))).toBe(false)
  })

  it('rejects unsafe names', async () => {
    await expect(moveImageFiles(root, '../x.jpg', 'pending', 'train', false)).rejects.toThrow(/Invalid image name/)
  })
})

describe('stale label in destination', () => {
  it('refuses to move a no-label image over a label already there', async () => {
    mkdirSync(join(root, 'tmp/test/labels'), { recursive: true })
    writeFileSync(join(root, 'tmp/test/labels/c.txt'), '3 0.5 0.5 0.1 0.1\n')
    await expect(moveImageFiles(root, 'c.jpg', 'pending', 'test', false)).rejects.toThrow(/already exists/)
    expect(existsSync(join(root, 'images/c.jpg'))).toBe(true)
  })
})
