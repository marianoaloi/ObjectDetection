/**
 * Offscreen canvas with the brightness / contrast model of `adjustments.ts` applied to its pixels.
 * The image must be loaded with CORS (`useLoadedImage` does): a canvas filter would be able to do
 * without, but it cannot express the model that is written to the file.
 */
import { applyAdjustmentsToRgba } from './adjustments'

export interface AdjustParams {
  /** -1..1 */
  bright: number
  /** -4..4, 1 = neutral */
  contrast: number
}

export function isNeutralAdjust(params: AdjustParams): boolean {
  return params.bright === 0 && params.contrast === 1
}

/** `null` when the environment has no 2D canvas (jsdom) or the size is empty. */
export function renderAdjusted(
  image: CanvasImageSource,
  width: number,
  height: number,
  params: AdjustParams
): HTMLCanvasElement | null {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  ctx.drawImage(image, 0, 0, w, h)
  if (isNeutralAdjust(params)) return canvas
  const data = ctx.getImageData(0, 0, w, h)
  applyAdjustmentsToRgba(data.data, params.bright, params.contrast)
  ctx.putImageData(data, 0, 0)
  return canvas
}
