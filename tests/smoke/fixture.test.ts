/** Sanity of the temp dataset fixture itself, and proof that building it leaves the source untouched. */
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FIXTURE_IMAGES,
  NO_LABEL_IMAGES,
  SOURCE_DB,
  SOURCE_ROOT,
  isInside,
  labelName,
  makeFixture,
  readDb,
  sourceAvailable,
  type Fixture
} from './fixture'

describe.skipIf(!sourceAvailable)('smoke fixture', () => {
  let fx: Fixture
  let before: { dbSize: number; dbMtime: number; images: number; labels: number }

  const sourceState = (): typeof before => {
    const st = statSync(SOURCE_DB)
    return {
      dbSize: st.size,
      dbMtime: st.mtimeMs,
      images: readdirSync(join(SOURCE_ROOT, 'images')).length,
      labels: readdirSync(join(SOURCE_ROOT, 'labels')).length
    }
  }

  beforeAll(() => {
    before = sourceState()
    fx = makeFixture()
  })
  afterAll(() => fx?.dispose())

  it('lives in os.tmpdir(), never inside the source dataset', () => {
    expect(isInside(realpathSync(tmpdir()), fx.root)).toBe(true)
    expect(isInside(SOURCE_ROOT, fx.root)).toBe(false)
  })

  it('copies every image, and a label for each except the has_label = 0 ones', () => {
    expect(readdirSync(join(fx.root, 'images')).sort()).toEqual([...FIXTURE_IMAGES].sort())
    for (const name of FIXTURE_IMAGES) {
      expect(existsSync(fx.labelPath(name)), name).toBe(!NO_LABEL_IMAGES.includes(name))
    }
    expect(readdirSync(join(fx.root, 'labels'))).toHaveLength(FIXTURE_IMAGES.length - NO_LABEL_IMAGES.length)
    expect(labelName('00000 (1).jpg')).toBe('00000 (1).txt')
  })

  it('trims the DB copy to the fixture images, with every result kind present', () => {
    const db = readDb(fx.dbPath)
    expect(db.runs).toEqual([{ id: 1, iou_thr: 0.5, n_images: FIXTURE_IMAGES.length }])
    expect(db.images.map((i) => i.image).sort()).toEqual([...FIXTURE_IMAGES].sort())
    expect(db.images.filter((i) => i.has_label === 0).map((i) => i.image)).toEqual([...NO_LABEL_IMAGES])
    expect(new Set(db.boxes.map((b) => b.result))).toEqual(
      new Set(['correct', 'confused', 'missed', 'false_positive'])
    )
    expect(db.boxes.every((b) => FIXTURE_IMAGES.includes(b.image))).toBe(true)
  })

  it('leaves the source dataset untouched', () => {
    expect(sourceState()).toEqual(before)
  })
})
