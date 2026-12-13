import { describe, expect, it } from 'vitest'
import { formatYoloLabel, parseYoloLabel } from './yolo'

describe('parseYoloLabel', () => {
  it('parses boxes with default ids', () => {
    const { boxes, skipped } = parseYoloLabel('3 0.5 0.5 0.2 0.1\n0 0.1 0.2 0.3 0.4\n')
    expect(skipped).toBe(0)
    expect(boxes).toEqual([
      { id: 'gt-0', classId: 3, x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
      { id: 'gt-1', classId: 0, x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    ])
  })
  it('handles empty text, blank lines, CRLF and extra whitespace', () => {
    expect(parseYoloLabel('')).toEqual({ boxes: [], skipped: 0 })
    const r = parseYoloLabel('\r\n  2   0.1\t0.2 0.3 0.4  \r\n\r\n')
    expect(r.boxes).toHaveLength(1)
    expect(r.skipped).toBe(0)
  })
  it('skips and counts short or non-numeric lines', () => {
    const r = parseYoloLabel('1 0.5 0.5 0.2\nabc 1 2 3 4\n1 0.5 0.5 0.2 x\n4 0.5 0.5 0.2 0.2\n')
    expect(r.boxes.map((b) => b.classId)).toEqual([4])
    expect(r.skipped).toBe(3)
  })
  it('truncates the class id like int(float(..)) and ignores extra fields', () => {
    const r = parseYoloLabel('2.0 0.5 0.5 0.2 0.2 0.1 0.1\n-1.7 0 0 0 0\n')
    expect(r.boxes.map((b) => b.classId)).toEqual([2, -1])
  })
  it('uses the custom id factory with the box index', () => {
    const r = parseYoloLabel('bad\n1 0 0 1 1\n2 0 0 1 1\n', (i) => `x${i}`)
    expect(r.boxes.map((b) => b.id)).toEqual(['x0', 'x1'])
  })
})

describe('formatYoloLabel', () => {
  it('returns an empty string for no boxes', () => {
    expect(formatYoloLabel([])).toBe('')
  })
  it('formats with 6 decimals and a trailing newline', () => {
    expect(formatYoloLabel([{ classId: 2, x: 0.5, y: 0.25, w: 0.1, h: 1 / 3 }])).toBe('2 0.500000 0.250000 0.100000 0.333333\n')
  })
  it('clamps coordinates to 0..1 and maps NaN to 0', () => {
    expect(formatYoloLabel([{ classId: 0, x: -0.2, y: 1.4, w: Number.NaN, h: 0.5 }])).toBe('0 0.000000 1.000000 0.000000 0.500000\n')
  })
  it('round-trips through parseYoloLabel', () => {
    const text = '5 0.123457 0.500000 0.250000 0.750000\n1 0.000000 1.000000 0.000000 1.000000\n'
    expect(formatYoloLabel(parseYoloLabel(text).boxes)).toBe(text)
  })
})
