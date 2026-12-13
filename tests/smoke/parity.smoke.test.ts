/**
 * matchBoxes / stats over the records the backend builds for the fixture must equal the rows that
 * compare_labels.py stored, in the same order (GT from the label files, preds from Workspace).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { DatasetSnapshot, MatchRow } from '../../src/shared/domain'
import { matchBoxes } from '../../src/shared/core/match'
import { datasetStats, summarizeImage } from '../../src/shared/core/stats'
import { PathApprovals } from '../../src/main/services/approvals'
import { Workspace } from '../../src/main/services/workspace'
import { makeFixture, readDb, sourceAvailable, type DbBoxRow, type Fixture } from './fixture'

type Projected = [string, number | null, number | null, number, number | null, number[] | null, number[] | null]

const fromRow = (r: MatchRow): Projected => [
  r.result,
  r.gt?.classId ?? null,
  r.pred?.classId ?? null,
  r.iou,
  r.pred?.conf ?? null,
  r.gt ? [r.gt.x, r.gt.y, r.gt.w, r.gt.h] : null,
  r.pred ? [r.pred.x, r.pred.y, r.pred.w, r.pred.h] : null
]

const fromDb = (b: DbBoxRow): Projected => [
  b.result,
  b.gt_class_id,
  b.pred_class_id,
  b.iou,
  b.conf,
  b.gt_x === null ? null : [b.gt_x, b.gt_y as number, b.gt_w as number, b.gt_h as number],
  b.pred_x === null ? null : [b.pred_x, b.pred_y as number, b.pred_w as number, b.pred_h as number]
]

describe.skipIf(!sourceAvailable)('parity of matchBoxes/stats with the fixture DB', () => {
  let fx: Fixture
  let userData: string
  let snap: DatasetSnapshot
  let db: ReturnType<typeof readDb>

  beforeAll(async () => {
    fx = makeFixture()
    userData = mkdtempSync(join(tmpdir(), 'objdet-smoke-ud-'))
    const approvals = await PathApprovals.load(join(userData, 'approvals.json'))
    await approvals.approve(fx.root)
    snap = await new Workspace(approvals).openDataset({ root: fx.root })
    db = readDb(fx.dbPath)
  })
  afterAll(() => {
    fx?.dispose()
    if (userData) rmSync(userData, { recursive: true, force: true })
  })

  it('reproduces every DB row of every image, in DB order, with identical IoU, conf and coordinates', () => {
    expect(snap.images.length).toBeGreaterThan(0)
    for (const record of snap.images) {
      const got = matchBoxes(record.gt, record.preds, snap.iouThr).map(fromRow)
      const want = db.boxes.filter((b) => b.image === record.name).map(fromDb)
      expect(got, record.name).toEqual(want)
    }
  })

  it('summarizeImage counts agree with the images table', () => {
    for (const row of db.images) {
      const record = snap.images.find((i) => i.name === row.image)!
      const summary = summarizeImage(matchBoxes(record.gt, record.preds, snap.iouThr))
      expect([summary.nGt, summary.nPred], row.image).toEqual([row.n_gt, row.n_pred])
    }
  })

  it('datasetStats agrees with v_per_class and v_confused_pairs of the fixture DB', () => {
    const stats = datasetStats(
      snap.images.map((r) => ({ gt: r.gt, rows: matchBoxes(r.gt, r.preds, snap.iouThr) })),
      snap.classSet.classes.length
    )
    const idOf = (name: string): number => [...db.classNames].find(([, n]) => n === name)![0]
    const view = new DatabaseSync(fx.dbPath, { readOnly: true })
    try {
      const perClass = view.prepare('SELECT * FROM v_per_class WHERE run_id = 1').all() as Array<{
        class: string
        n_gt: number
        correct: number
        confused: number
        missed: number
        recall_pct: number
        avg_conf_correct: number | null
      }>
      expect(perClass.length).toBeGreaterThan(0)
      for (const v of perClass) {
        const c = stats.classes[idOf(v.class)]
        expect([c.nGt, c.correct, c.confused, c.missed, c.recallPct, c.avgConfCorrect], v.class).toEqual([
          v.n_gt,
          v.correct,
          v.confused,
          v.missed,
          v.recall_pct,
          v.avg_conf_correct
        ])
      }
      const pairs = view.prepare('SELECT * FROM v_confused_pairs WHERE run_id = 1').all() as Array<{
        gt_class: string
        pred_class: string
        n: number
        avg_conf: number
        avg_iou: number
      }>
      const key = (g: number, p: number): string => `${g}->${p}`
      const got = new Map(stats.pairs.map((p) => [key(p.gtClassId, p.predClassId), [p.n, p.avgConf, p.avgIou]]))
      expect(got.size).toBe(pairs.length)
      for (const p of pairs) {
        expect(got.get(key(idOf(p.gt_class), idOf(p.pred_class))), `${p.gt_class}->${p.pred_class}`).toEqual([
          p.n,
          p.avg_conf,
          p.avg_iou
        ])
      }
      expect(stats.totalImages).toBe(db.images.length)
      expect(stats.noClassImages).toBe(db.images.filter((i) => i.n_gt === 0).length)
    } finally {
      view.close()
    }
  })
})
