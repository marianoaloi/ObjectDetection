import { describe, expect, it } from 'vitest'
import { matchBoxes } from '@shared/core/match'
import { sampleImages } from '../testing/fixtures'
import { RESULT_COLORS, buildShapes } from './shapes'

const name = (id: number): string => ['peito', 'buceta', 'cu'][id] ?? `#${String(id)}`
const rowsOf = (i: number) => {
  const r = sampleImages()[i]
  return matchBoxes(r?.gt ?? [], r?.preds ?? [], 0.5)
}

describe('buildShapes', () => {
  it('colours GT by result and tags confusions gt→pred', () => {
    const shapes = buildShapes(rowsOf(1), name, { showGt: true, showPred: false, hideTags: false })
    expect(shapes).toHaveLength(1)
    expect(shapes[0]).toMatchObject({ color: RESULT_COLORS.confused, dashed: false, tag: 'peito\u2192buceta' })
  })
  it('draws false positives magenta dashed with confidence, missed red', () => {
    const shapes = buildShapes(rowsOf(2), name, { showGt: true, showPred: true, hideTags: false })
    expect(shapes.find((s) => s.dashed)).toMatchObject({ color: RESULT_COLORS.false_positive, tag: 'cu 50' })
    expect(shapes.find((s) => !s.dashed)?.color).toBe(RESULT_COLORS.missed)
  })
  it('hides tags and honours the toggles', () => {
    const rows = rowsOf(2)
    expect(buildShapes(rows, name, { showGt: true, showPred: true, hideTags: true }).every((s) => s.tag === null)).toBe(true)
    expect(buildShapes(rows, name, { showGt: false, showPred: false, hideTags: false })).toEqual([])
  })
})
