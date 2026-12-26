import { describe, expect, it } from 'vitest'
import { decodeDetections, letterboxFor, modelClassCount, outputLayout } from './yoloDecode'

const INPUT = { width: 640, height: 640 }
/** 1280x640 image: scaled by 0.5 to 640x320, 160 px of padding above and below. */
const LB = letterboxFor({ width: 1280, height: 640 }, INPUT)

/** [1, 25200, 5 + classes] with the given anchors filled in. */
function yolov5(anchors: number[][]): { data: Float32Array; dims: number[] } {
  const cols = anchors[0].length
  const data = new Float32Array(25200 * cols)
  anchors.forEach((a, i) => data.set(a, i * cols))
  return { data, dims: [1, 25200, cols] }
}

describe('letterboxFor', () => {
  it('centres the scaled image; an odd padding pixel goes to the bottom', () => {
    expect(LB).toMatchObject({ scale: 0.5, padX: 0, padY: 160, resizedWidth: 640, resizedHeight: 320 })
    expect(letterboxFor({ width: 640, height: 637 }, INPUT).padY).toBe(1)
  })
})

describe('outputLayout', () => {
  it('tells the three exports apart and counts the classes', () => {
    expect(outputLayout([1, 25200, 16], INPUT)).toBe('yolov5')
    expect(outputLayout([1, 25200, 6], INPUT)).toBe('yolov5')
    expect(outputLayout([1, 8400, 16], INPUT)).toBe('yolov5')
    expect(outputLayout([1, 15, 8400], INPUT)).toBe('anchorFree')
    expect(outputLayout([1, 300, 6], INPUT)).toBe('end2end')
    expect(modelClassCount([1, 8400, 16], INPUT)).toBe(11)
    expect(modelClassCount([1, 15, 8400], INPUT)).toBe(11)
    expect(modelClassCount([1, 300, 6], INPUT)).toBeNull()
  })
  it('refuses a classifier', () => {
    expect(() => outputLayout([1, 1000], INPUT)).toThrow(/not a YOLO detection model/)
  })
})

describe('decodeDetections', () => {
  it('undoes the letterbox and multiplies objectness by the class score', () => {
    const { data, dims } = yolov5([[320, 320, 64, 32, 0.9, 0.1, 0.8]])
    const [d] = decodeDetections(data, dims, INPUT, LB, 0.25)
    expect(d.classId).toBe(1)
    expect(d.conf).toBeCloseTo(0.72)
    expect([d.x, d.y, d.w, d.h].map((v) => +v.toFixed(5))).toEqual([0.5, 0.5, 0.1, 0.1])
  })
  it('drops low confidence and same-class overlaps, keeps overlapping boxes of other classes', () => {
    const { data, dims } = yolov5([
      [320, 320, 64, 64, 1, 0.6, 0],
      [321, 320, 64, 64, 1, 0.9, 0],
      [320, 320, 64, 64, 1, 0, 0.7],
      [100, 320, 64, 64, 0.5, 0.4, 0]
    ])
    const found = decodeDetections(data, dims, INPUT, LB, 0.25)
    expect(found.map((d) => [d.classId, +d.conf.toFixed(2)])).toEqual([[0, 0.9], [1, 0.7]])
  })
  it('clips a box to the image', () => {
    const { data, dims } = yolov5([[0, 320, 128, 64, 1, 0.9, 0]])
    const [d] = decodeDetections(data, dims, INPUT, LB, 0.25)
    expect([d.x, d.w].map((v) => +v.toFixed(5))).toEqual([0.05, 0.1])
  })
  it('reads the column-per-anchor and the already-suppressed layouts', () => {
    const free = new Float32Array(6 * 8400)
    ;[320, 320, 64, 32, 0.1, 0.8].forEach((v, r) => { free[r * 8400 + 7] = v })
    expect(decodeDetections(free, [1, 6, 8400], INPUT, LB, 0.25)).toMatchObject([{ classId: 1 }])
    const end = new Float32Array(300 * 6)
    end.set([288, 304, 352, 336, 0.8, 3])
    const [d] = decodeDetections(end, [1, 300, 6], INPUT, LB, 0.25)
    expect(d.classId).toBe(3)
    expect(d.w).toBeCloseTo(0.1)
  })
})
