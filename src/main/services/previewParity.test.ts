/** What the crop dialog previews must be what is written: its maths against the pixels of `applyEdit`. */
import { describe, expect, it } from 'vitest'
import type { ImageEdit } from '../../shared/domain'
import { adjustChannel, buildImageEdit, NEUTRAL_SLIDERS } from '../../renderer/src/components/CropDialog/adjustments'
import { displayedToSourcePoint } from '../../renderer/src/components/CropDialog/paint'
import { applyEdit, type RawImage } from './imageEdit'

const WIDE = { width: 80, height: 50 }

describe('brightness and contrast', () => {
  /** Every grey level once. */
  const ramp: RawImage = { data: Buffer.from(Array.from({ length: 256 }, (_, v) => [v, v, v]).flat()), width: 256, height: 1, channels: 3 }

  it.each([
    [30, 100], [-60, 100], [255, 100], [0, 150], [0, 60], [0, -100], [0, 400], [30, 150], [-60, 60], [45, -235], [5, 105]
  ])('brightness %i, contrast %i: every level is written as previewed', async (brightness, contrast) => {
    const edit = buildImageEdit(null, { ...NEUTRAL_SLIDERS, brightness, contrast })
    const out = await applyEdit(ramp, edit)
    const written = Array.from({ length: 256 }, (_, v) => out.data[v * out.channels])
    expect(written).toEqual(Array.from({ length: 256 }, (_, v) => adjustChannel(v, edit.bright ?? 0, edit.contrast ?? 1)))
  })
})

describe('rotation', () => {
  /** Position-coded picture: red tells x, green tells y, blue marks the picture against the black bars. */
  const source: RawImage = {
    data: Buffer.from(Array.from({ length: WIDE.width * WIDE.height }, (_, i) => [(i % WIDE.width) * 3, Math.floor(i / WIDE.width) * 5, 255]).flat()),
    ...WIDE,
    channels: 3
  }

  it.each([0, 45, 90, 135, 180, -45, -90, -135, -180])('%i degrees: each saved pixel comes from the previewed place', async (rotation) => {
    // the paint is off the picture: it only makes the edit of 0 degrees not neutral
    const edit: ImageEdit = { ...buildImageEdit(null, { ...NEUTRAL_SLIDERS, rotation }), paint: [{ size: 1, points: [-50, -50] }] }
    const out = await applyEdit(source, edit)
    expect([out.width, out.height]).toEqual([WIDE.width, WIDE.height])
    for (let y = 2; y < WIDE.height; y += 5) {
      for (let x = 2; x < WIDE.width; x += 5) {
        const o = (y * out.width + x) * out.channels
        const [r = 0, g = 0, b = 0] = out.data.subarray(o, o + 3)
        const p = displayedToSourcePoint({ x: x + 0.5, y: y + 0.5 }, WIDE, rotation)
        const edge = Math.min(p.x, p.y, WIDE.width - p.x, WIDE.height - p.y)
        if (edge < -2) expect([r, g, b], `bar at ${String(x)},${String(y)}`).toEqual([0, 0, 0])
        if (edge <= 2) continue
        // sharp rounds the size of the turned picture, which moves it by about a pixel at diagonal angles
        expect(Math.abs(r / 3 + 0.5 - p.x), `x at ${String(x)},${String(y)}`).toBeLessThanOrEqual(2)
        expect(Math.abs(g / 5 + 0.5 - p.y), `y at ${String(x)},${String(y)}`).toBeLessThanOrEqual(2)
      }
    }
  })
})
