/** Read-only access to compare_results.db (node:sqlite, no native module). */
import { DatabaseSync } from 'node:sqlite'
import type { PredBox, RunInfo } from '../../shared/domain'

interface RunRow {
  id: number
  created: string
  weights: string | null
  conf: number | null
  iou_thr: number | null
  n_images: number | null
}
interface PredRow {
  image: string
  pred_class_id: number
  conf: number
  pred_x: number
  pred_y: number
  pred_w: number
  pred_h: number
}
interface ClassRow {
  id: number
  name: string | null
}

export class ResultsDb {
  private constructor(private readonly db: DatabaseSync) {}

  static open(dbPath: string): ResultsDb {
    return new ResultsDb(new DatabaseSync(dbPath, { readOnly: true }))
  }

  close(): void {
    this.db.close()
  }

  private all<T>(sql: string, ...params: Array<number | string>): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[]
  }

  runs(): RunInfo[] {
    const rows = this.all<RunRow>('SELECT id, created, weights, conf, iou_thr, n_images FROM runs ORDER BY id')
    return rows.map((r) => ({
      id: r.id,
      created: r.created ?? '',
      weights: r.weights ?? '',
      conf: r.conf ?? 0,
      iouThr: r.iou_thr ?? 0.5,
      nImages: r.n_images ?? 0
    }))
  }

  imageNames(runId: number): string[] {
    return this.all<{ image: string }>('SELECT image FROM images WHERE run_id = ? ORDER BY image', runId).map(
      (r) => r.image
    )
  }

  /** Predictions per image: rows with a predicted class, ordered by confidence descending. */
  predictions(runId: number): Map<string, PredBox[]> {
    const rows = this.all<PredRow>(
      `SELECT image, pred_class_id, conf, pred_x, pred_y, pred_w, pred_h FROM boxes
       WHERE run_id = ? AND pred_class_id IS NOT NULL ORDER BY conf DESC, rowid`,
      runId
    )
    const byImage = new Map<string, PredBox[]>()
    for (const r of rows) {
      const list = byImage.get(r.image) ?? []
      list.push({ id: `pred-${list.length}`, classId: r.pred_class_id, conf: r.conf, x: r.pred_x, y: r.pred_y, w: r.pred_w, h: r.pred_h })
      byImage.set(r.image, list)
    }
    return byImage
  }

  /** Class names by id (index), gaps filled with "class <id>". Used when there is no .maloi. */
  classNames(runId: number): string[] {
    const rows = this.all<ClassRow>(
      `SELECT gt_class_id AS id, gt_class AS name FROM boxes WHERE run_id = ? AND gt_class_id IS NOT NULL
       UNION SELECT pred_class_id, pred_class FROM boxes WHERE run_id = ? AND pred_class_id IS NOT NULL
       ORDER BY id`,
      runId,
      runId
    )
    const names: string[] = []
    for (const r of rows) names[r.id] = r.name ?? `class ${r.id}`
    return Array.from({ length: names.length }, (_, i) => names[i] ?? `class ${i}`)
  }
}
