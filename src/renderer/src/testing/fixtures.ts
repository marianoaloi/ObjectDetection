import type { ClassSet, DatasetSnapshot, GtBox, ImageRecord, PredBox, Split } from '@shared/domain'

export const box = (x: number, y = 0.5, w = 0.2, h = 0.2) => ({ x, y, w, h })

export const gt = (id: string, classId: number, x: number): GtBox => ({ id, classId, ...box(x) })
export const pred = (id: string, classId: number, x: number, conf = 0.9): PredBox => ({
  id, classId, conf, ...box(x)
})

export function record(
  name: string,
  split: Split,
  gts: GtBox[],
  preds: PredBox[],
  version = 0
): ImageRecord {
  return { name, split, imagePath: `C:\\ds\\images\\${name}`, labelPath: null, gt: gts, preds, version }
}

export const CLASS_SET: ClassSet = {
  classes: [
    { id: 0, name: 'peito', key: 'S' },
    { id: 1, name: 'buceta', key: 'D' },
    { id: 2, name: 'cu', key: 'Q' }
  ],
  groups: [{ name: 'g01', expr: '0 || 1', ast: { op: 'or', args: [{ op: 'class', id: 0 }, { op: 'class', id: 1 }] } }],
  focus: [0],
  unfocus: [2],
  maloiPath: null,
  configPath: null
}

/** a: perfect class 0; b: class 0 confused as 1; c: class 1 missed + fp class 2; d: no GT, no pred. */
export function sampleImages(): ImageRecord[] {
  return [
    record('a.jpg', 'pending', [gt('g0', 0, 0.3)], [pred('p0', 0, 0.3)]),
    record('b.jpg', 'pending', [gt('g0', 0, 0.3)], [pred('p0', 1, 0.3, 0.6)]),
    record('c.jpg', 'train', [gt('g0', 1, 0.3)], [pred('p0', 2, 0.8, 0.5)]),
    record('d.jpg', 'pending', [], [])
  ]
}

export function snapshot(images: ImageRecord[] = sampleImages()): DatasetSnapshot {
  return {
    root: 'C:\\ds', dbPath: 'C:\\ds\\compare_results.db',
    runs: [{ id: 1, created: '2026-01-01', weights: 'best.onnx', conf: 0.25, iouThr: 0.5, nImages: images.length }],
    runId: 1, iouThr: 0.5, classSet: CLASS_SET, images, warnings: []
  }
}
