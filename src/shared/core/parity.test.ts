import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { GtBox, PredBox } from '../domain'
import { matchBoxes } from './match'
import { datasetStats, type ImageRows } from './stats'
import { parseYoloLabel } from './yolo'

const ROOT = 'C:/Users/maria/Downloads/j3/xxx'
const DB_PATH = join(ROOT, 'compare_results.db')

interface DbBox {
  image: string
  result: string
  gt_class_id: number | null
  pred_class_id: number | null
  conf: number | null
  pred_x: number | null
  pred_y: number | null
  pred_w: number | null
  pred_h: number | null
}

const key = (r: string, g: number | null, p: number | null): string => `${r}|${g}|${p}`

// The app works on this dataset: images move to tmp/<split> and labels get edited. The DB was made
// from the original labels, so read each label where it now lives, or its first journaled `before`.
const LABEL_DIRS = ['labels', 'tmp/train/labels', 'tmp/R/labels', 'tmp/test/labels', 'tmp/validation/labels'].map((d) => join(ROOT, d))
const JOURNAL = join(ROOT, 'tmp', 'objdet-journal.jsonl')

function originalLabels(): Map<string, string> {
  const first = new Map<string, string>()
  if (!existsSync(JOURNAL)) return first
  for (const line of readFileSync(JOURNAL, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    const e = JSON.parse(line) as { kind?: string; name?: string; before?: string }
    if (e.kind === 'label' && typeof e.name === 'string' && typeof e.before === 'string' && !first.has(e.name)) {
      first.set(e.name, e.before)
    }
  }
  return first
}
const ORIGINAL = originalLabels()

function readGt(image: string): GtBox[] {
  const before = ORIGINAL.get(image)
  if (before !== undefined) return parseYoloLabel(before).boxes
  const name = image.replace(/\.[^.]+$/, '') + '.txt'
  const file = LABEL_DIRS.map((d) => join(d, name)).find((f) => existsSync(f))
  return file === undefined ? [] : parseYoloLabel(readFileSync(file, 'utf8')).boxes
}

describe.skipIf(!existsSync(DB_PATH))('parity with compare_results.db', () => {
  const db = new DatabaseSync(DB_PATH, { readOnly: true })
  const run = db.prepare('SELECT id, iou_thr FROM runs ORDER BY id LIMIT 1').get() as { id: number; iou_thr: number }
  const boxes = db.prepare('SELECT * FROM boxes WHERE run_id = ? ORDER BY rowid').all(run.id) as unknown as DbBox[]
  const images = db.prepare('SELECT image FROM images WHERE run_id = ? ORDER BY image').all(run.id) as unknown as Array<{ image: string }>
  const byImage = new Map<string, DbBox[]>()
  for (const b of boxes) byImage.set(b.image, [...(byImage.get(b.image) ?? []), b])

  const computed: ImageRows[] = []
  const mismatches: string[] = []
  for (const { image } of images) {
    const rows = byImage.get(image) ?? []
    const gt = readGt(image)
    const preds: PredBox[] = rows
      .filter((r) => r.pred_class_id !== null)
      .sort((a, b) => (b.conf as number) - (a.conf as number))
      .map((r, i) => ({ id: `p${i}`, classId: r.pred_class_id as number, conf: r.conf as number, x: r.pred_x as number, y: r.pred_y as number, w: r.pred_w as number, h: r.pred_h as number }))
    const matched = matchBoxes(gt, preds, run.iou_thr)
    computed.push({ gt, rows: matched })
    const want = rows.map((r) => key(r.result, r.gt_class_id, r.pred_class_id)).sort()
    const got = matched.map((r) => key(r.result, r.gt?.classId ?? null, r.pred?.classId ?? null)).sort()
    if (JSON.stringify(want) !== JSON.stringify(got)) mismatches.push(image)
  }

  it('reproduces every image row multiset', () => {
    expect(images.length).toBeGreaterThan(0)
    expect(mismatches).toEqual([])
  })

  it('reproduces v_per_class', () => {
    const names = db.prepare('SELECT DISTINCT gt_class_id AS id, gt_class AS name FROM boxes WHERE gt_class_id IS NOT NULL').all() as unknown as Array<{ id: number; name: string }>
    const stats = datasetStats(computed, Math.max(...names.map((n) => n.id)) + 1)
    const view = db.prepare('SELECT * FROM v_per_class WHERE run_id = ?').all(run.id) as unknown as Array<{ class: string; n_gt: number; correct: number; confused: number; missed: number; recall_pct: number; avg_conf_correct: number | null }>
    expect(view.length).toBeGreaterThan(0)
    for (const v of view) {
      const id = names.find((n) => n.name === v.class)?.id as number
      const c = stats.classes[id]
      expect({ n: c.nGt, c: c.correct, x: c.confused, m: c.missed, r: c.recallPct, a: c.avgConfCorrect }).toEqual({ n: v.n_gt, c: v.correct, x: v.confused, m: v.missed, r: v.recall_pct, a: v.avg_conf_correct })
    }
  })
})
