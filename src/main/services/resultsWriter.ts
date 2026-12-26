/** Appends a run to compare_results.db with the exact tables and views of compare_labels.py. */
import { existsSync, unlinkSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { MatchRow, XYWH } from '../../shared/domain'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs(
  id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP,
  weights TEXT, conf REAL, iou_thr REAL, n_images INTEGER);
CREATE TABLE IF NOT EXISTS images(
  run_id INTEGER, image TEXT, n_gt INTEGER, n_pred INTEGER, has_label INTEGER,
  PRIMARY KEY(run_id, image));
CREATE TABLE IF NOT EXISTS boxes(
  run_id INTEGER, image TEXT,
  result TEXT,            -- correct | confused | missed | false_positive
  gt_class_id INTEGER, gt_class TEXT,
  pred_class_id INTEGER, pred_class TEXT,
  iou REAL, conf REAL,
  gt_x REAL, gt_y REAL, gt_w REAL, gt_h REAL,        -- normalized xywh
  pred_x REAL, pred_y REAL, pred_w REAL, pred_h REAL);
CREATE INDEX IF NOT EXISTS ix_boxes ON boxes(run_id, result, gt_class_id, pred_class_id);

DROP VIEW IF EXISTS v_confusion;
CREATE VIEW v_confusion AS      -- rows: truth, cols: prediction ('background' = missed / FP)
SELECT run_id, COALESCE(gt_class,'background') AS truth,
       COALESCE(pred_class,'background') AS predicted, COUNT(*) AS n
FROM boxes GROUP BY run_id, truth, predicted;

DROP VIEW IF EXISTS v_per_class;
CREATE VIEW v_per_class AS
SELECT run_id, gt_class AS class, COUNT(*) AS n_gt,
  SUM(result='correct') AS correct, SUM(result='confused') AS confused, SUM(result='missed') AS missed,
  ROUND(100.0*SUM(result='correct')/COUNT(*),1) AS recall_pct,
  ROUND(AVG(CASE WHEN result='correct' THEN conf END),3) AS avg_conf_correct
FROM boxes WHERE gt_class IS NOT NULL GROUP BY run_id, gt_class;

DROP VIEW IF EXISTS v_confused_pairs;
CREATE VIEW v_confused_pairs AS  -- which classes get mixed up (the main "bad definition" signal)
SELECT run_id, gt_class, pred_class, COUNT(*) AS n, ROUND(AVG(conf),3) AS avg_conf, ROUND(AVG(iou),3) AS avg_iou
FROM boxes WHERE result='confused' GROUP BY run_id, gt_class, pred_class ORDER BY n DESC;
`

export interface NewRun {
  /** When the detection started: image edits journaled before it are already in the predictions. */
  startedAt: Date
  weights: string
  conf: number
  iouThr: number
}

export interface ComparedImage {
  name: string
  hasLabel: boolean
  rows: readonly MatchRow[]
}

/** Fails early (before a long detection) when an existing file is not a usable SQLite database. */
export function checkResultsDb(dbPath: string): void {
  if (!existsSync(dbPath)) return
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    db.prepare('SELECT COUNT(*) FROM sqlite_master').get()
  } catch (error) {
    throw new Error(`${dbPath} exists but is not a readable database: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    db.close()
  }
}

const xywh = (b: XYWH | null): Array<number | null> => (b === null ? [null, null, null, null] : [b.x, b.y, b.w, b.h])

/** Writes the whole run in one transaction and returns its id. Earlier runs are kept. */
export function appendRun(dbPath: string, run: NewRun, images: readonly ComparedImage[], className: (id: number) => string): number {
  const isNew = !existsSync(dbPath)
  const db = new DatabaseSync(dbPath)
  let done = false
  try {
    db.exec('BEGIN IMMEDIATE')
    db.exec(SCHEMA)
    // UTC like CURRENT_TIMESTAMP, with milliseconds
    const created = run.startedAt.toISOString().replace('T', ' ').replace('Z', '')
    const { lastInsertRowid } = db
      .prepare('INSERT INTO runs(created,weights,conf,iou_thr,n_images) VALUES(?,?,?,?,?)')
      .run(created, run.weights, run.conf, run.iouThr, images.length)
    const runId = Number(lastInsertRowid)
    const addImage = db.prepare('INSERT INTO images VALUES(?,?,?,?,?)')
    const addBox = db.prepare('INSERT INTO boxes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    for (const { name, hasLabel, rows } of images) {
      addImage.run(runId, name, rows.filter((r) => r.gt).length, rows.filter((r) => r.pred).length, hasLabel ? 1 : 0)
      for (const { result, gt, pred, iou } of rows) {
        addBox.run(
          runId, name, result,
          gt?.classId ?? null, gt ? className(gt.classId) : null,
          pred?.classId ?? null, pred ? className(pred.classId) : null,
          iou, pred?.conf ?? null,
          ...xywh(gt), ...xywh(pred)
        )
      }
    }
    db.exec('COMMIT')
    done = true
    return runId
  } finally {
    // Closing rolls an unfinished transaction back; do not leave an empty file we created.
    db.close()
    if (!done && isNew && existsSync(dbPath)) unlinkSync(dbPath)
  }
}
