/** Temp-dir fixtures for tests: a tiny dataset root with a small compare_results.db. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function makeTempDir(prefix = 'objdet-'): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

const SCHEMA = `
CREATE TABLE runs(id INTEGER PRIMARY KEY, created TEXT, weights TEXT, conf REAL, iou_thr REAL, n_images INTEGER);
CREATE TABLE images(run_id INTEGER, image TEXT, n_gt INTEGER, n_pred INTEGER, has_label INTEGER, PRIMARY KEY(run_id, image));
CREATE TABLE boxes(run_id INTEGER, image TEXT, result TEXT, gt_class_id INTEGER, gt_class TEXT, pred_class_id INTEGER, pred_class TEXT,
  iou REAL, conf REAL, gt_x REAL, gt_y REAL, gt_w REAL, gt_h REAL, pred_x REAL, pred_y REAL, pred_w REAL, pred_h REAL);`

/** Root with images a.jpg, b.jpg, c.jpg (c has no label) and labels a.txt, b.txt. */
export function makeDatasetRoot(): string {
  const root = makeTempDir()
  mkdirSync(join(root, 'images'))
  mkdirSync(join(root, 'labels'))
  for (const n of ['a', 'b', 'c']) writeFileSync(join(root, 'images', `${n}.jpg`), `img-${n}`)
  writeFileSync(join(root, 'labels', 'a.txt'), '1 0.5 0.5 0.2 0.2\n')
  writeFileSync(join(root, 'labels', 'b.txt'), '0 0.4 0.4 0.1 0.1\n2 0.6 0.6 0.1 0.1\n')
  const db = new DatabaseSync(join(root, 'compare_results.db'))
  db.exec(SCHEMA)
  db.exec(`INSERT INTO runs VALUES (1,'2026-01-01','w.pt',0.25,0.5,3)`)
  for (const n of ['a', 'b', 'c']) db.exec(`INSERT INTO images VALUES (1,'${n}.jpg',1,1,1)`)
  db.exec(`INSERT INTO boxes(run_id,image,result,gt_class_id,gt_class,pred_class_id,pred_class,iou,conf,pred_x,pred_y,pred_w,pred_h)
    VALUES (1,'a.jpg','correct',1,'buceta',1,'buceta',0.9,0.5,0.5,0.5,0.2,0.2),
           (1,'a.jpg','false_positive',NULL,NULL,2,'cu',0,0.9,0.1,0.1,0.1,0.1),
           (1,'b.jpg','missed',0,'peito',NULL,NULL,0,NULL,NULL,NULL,NULL,NULL)`)
  db.close()
  return root
}
