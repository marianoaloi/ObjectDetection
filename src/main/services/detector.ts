/**
 * Runs a YOLO .onnx model over image files. onnxruntime-node (a native module) is imported only
 * here and only when a model is loaded, so the rest of the app works without it.
 */
import { readFile } from 'node:fs/promises'
import type { InferenceSession } from 'onnxruntime-node'
import sharp from 'sharp'
import {
  decodeDetections,
  letterboxFor,
  modelClassCount,
  type Detection,
  type InputSize,
  type Letterbox
} from '../../shared/core/yoloDecode'

/** Input size of a model exported with dynamic axes (Ultralytics' default imgsz). */
const DEFAULT_INPUT = 640
/** Ultralytics' letterbox grey. */
const PAD = 114 / 255

export interface RgbImage extends InputSize {
  /** Interleaved 8-bit RGB. */
  data: Uint8Array
}

export interface PreparedImage {
  tensor: Float32Array
  letterbox: Letterbox
}

export interface Detector {
  /** Decodes and letterboxes an image file; separate from detect() so the next image can be prepared early. */
  prepare(imagePath: string): Promise<PreparedImage>
  /** Detections above `conf`, normalized to the image, confidence descending. */
  detect(image: PreparedImage, conf: number): Promise<Detection[]>
  /** Classes the model outputs; null until the first detect() or when the output does not tell. */
  classCount(): number | null
  dispose(): Promise<void>
}

/** RGB pixels with the EXIF orientation applied, as cv2.imread gives them to the Python script. */
async function loadRgb(path: string): Promise<RgbImage> {
  const { data, info } = await sharp(await readFile(path), { failOn: 'none' })
    .rotate()
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/** Source sample positions and weights along one axis (pixel-centre aligned, edges clamped). */
function axis(from: number, to: number): Array<{ a: number; b: number; w: number }> {
  return Array.from({ length: to }, (_, i) => {
    const s = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / to - 0.5))
    const a = Math.floor(s)
    return { a, b: Math.min(from - 1, a + 1), w: s - a }
  })
}

/**
 * Letterboxed CHW tensor in 0..1. Plain bilinear without antialiasing, like cv2.INTER_LINEAR: the
 * model is evaluated by Ultralytics that way, and a smoother resize shifts the confidences.
 */
export function toTensor(image: RgbImage, input: InputSize): PreparedImage {
  const letterbox = letterboxFor(image, input)
  const { padX, padY, resizedWidth, resizedHeight } = letterbox
  const plane = input.width * input.height
  const tensor = new Float32Array(plane * 3).fill(PAD)
  const { data } = image
  const xs = axis(image.width, resizedWidth)
  const ys = axis(image.height, resizedHeight)
  for (let y = 0; y < resizedHeight; y++) {
    const { a, b, w: wy } = ys[y]
    const top = a * image.width
    const bottom = b * image.width
    for (let x = 0; x < resizedWidth; x++) {
      const { a: l, b: r, w: wx } = xs[x]
      const out = (padY + y) * input.width + padX + x
      for (let c = 0; c < 3; c++) {
        const up = data[(top + l) * 3 + c] * (1 - wx) + data[(top + r) * 3 + c] * wx
        const down = data[(bottom + l) * 3 + c] * (1 - wx) + data[(bottom + r) * 3 + c] * wx
        tensor[plane * c + out] = Math.round(up * (1 - wy) + down * wy) / 255
      }
    }
  }
  return { tensor, letterbox }
}

/** Fixed input size of the model, or the default for dynamic axes. */
function inputSizeOf(session: InferenceSession): InputSize {
  const meta = session.inputMetadata[0]
  const shape = meta?.isTensor ? meta.shape : []
  if (shape.length !== 4 || (typeof shape[1] === 'number' && shape[1] !== 3)) {
    throw new Error('This is not a YOLO detection model: its input is not an RGB image.')
  }
  const side = (v: number | string): number => (typeof v === 'number' && v > 0 ? v : DEFAULT_INPUT)
  return { width: side(shape[3]), height: side(shape[2]) }
}

export async function loadDetector(modelPath: string): Promise<Detector> {
  const ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(modelPath).catch((error: unknown) => {
    throw new Error(`Could not load the ONNX model ${modelPath}: ${error instanceof Error ? error.message : String(error)}`)
  })
  let input: InputSize
  try {
    input = inputSizeOf(session)
  } catch (error) {
    await session.release()
    throw error
  }
  let classes: number | null = null
  return {
    prepare: async (path) => toTensor(await loadRgb(path), input),
    detect: async ({ tensor, letterbox }, conf) => {
      const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', tensor, [1, 3, input.height, input.width]) }
      const output = (await session.run(feeds))[session.outputNames[0]]
      classes = modelClassCount(output.dims, input)
      return decodeDetections(output.data as Float32Array, output.dims, input, letterbox, conf)
    },
    classCount: () => classes,
    dispose: () => session.release()
  }
}
