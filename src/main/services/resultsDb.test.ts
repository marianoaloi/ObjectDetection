import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ResultsDb } from './resultsDb'

const REAL = 'C:/Users/maria/Downloads/j3/xxx/compare_results.db'

describe.skipIf(!existsSync(REAL))('ResultsDb on the real database (read-only)', () => {
  it('reads runs, images and ordered predictions', () => {
    const db = ResultsDb.open(REAL)
    try {
      const runs = db.runs()
      expect(runs).toHaveLength(1)
      expect(db.imageNames(runs[0].id)).toHaveLength(2496)
      const preds = [...db.predictions(runs[0].id).values()]
      for (const list of preds) {
        for (let i = 1; i < list.length; i++) expect(list[i - 1].conf).toBeGreaterThanOrEqual(list[i].conf)
      }
      expect(db.classNames(runs[0].id).length).toBeGreaterThanOrEqual(10)
    } finally {
      db.close()
    }
  })

  it('cannot write', () => {
    const db = ResultsDb.open(REAL)
    expect(() => (db as unknown as { db: { exec(s: string): void } }).db.exec('DELETE FROM runs')).toThrow()
    db.close()
  })
})
