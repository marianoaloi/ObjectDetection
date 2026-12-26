/**
 * White brush of the CropDialog. Strokes are kept in SOURCE pixels, so they stay on the same detail
 * when the preview rotation or the window size changes. Pure, no DOM.
 */
import type { PaintStroke } from '@shared/domain'
import { displayedSize, type Point } from './cropMath'
import type { Size } from './geometry'

export const BRUSH_MIN = 1

export interface PaintModel {
  strokes: readonly PaintStroke[]
  /** The mouse is down: moves extend the last stroke. */
  drawing: boolean
}

export const EMPTY_PAINT: PaintModel = { strokes: [], drawing: false }

/** Biggest brush (diameter in source pixels): half of the short side. */
export function maxBrush(source: Size): number {
  return Math.max(20, Math.round(Math.min(source.width, source.height) / 2))
}

export function defaultBrush(source: Size): number {
  return Math.max(4, Math.round(Math.min(source.width, source.height) / 25))
}

/** A point of the rotated preview back to the source: the preview turns about the picture centre. */
export function displayedToSourcePoint(p: Point, source: Size, rotationCw: number): Point {
  const display = displayedSize(source, rotationCw)
  const rad = (rotationCw * Math.PI) / 180
  const dx = p.x - display.width / 2
  const dy = p.y - display.height / 2
  return {
    x: source.width / 2 + dx * Math.cos(rad) + dy * Math.sin(rad),
    y: source.height / 2 - dx * Math.sin(rad) + dy * Math.cos(rad)
  }
}

/** A tenth of a pixel is enough, and keeps the journal small. */
const round = (v: number): number => Math.round(v * 10) / 10

export function pressPaint(model: PaintModel, p: Point, size: number): PaintModel {
  return { strokes: [...model.strokes, { size, points: [round(p.x), round(p.y)] }], drawing: true }
}

/** Adds a point unless it is closer than `minStep` source pixels to the last one. */
export function movePaint(model: PaintModel, p: Point, minStep: number): PaintModel {
  const last = model.strokes[model.strokes.length - 1]
  if (!model.drawing || last === undefined) return model
  const [x = 0, y = 0] = last.points.slice(-2)
  if (Math.hypot(p.x - x, p.y - y) < minStep) return model
  return { ...model, strokes: [...model.strokes.slice(0, -1), { ...last, points: [...last.points, round(p.x), round(p.y)] }] }
}

export function releasePaint(model: PaintModel): PaintModel {
  return model.drawing ? { ...model, drawing: false } : model
}

export function undoPaint(model: PaintModel): PaintModel {
  return { strokes: model.strokes.slice(0, -1), drawing: false }
}
