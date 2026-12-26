/**
 * The picture, its preview adjustments and the rubber band, drawn with react-konva. Pointer input
 * is captured on the wrapper `div` (pointer capture keeps a drag alive outside the picture) and
 * reported in pixels of the previewed image; the state machine lives in `selection.ts`.
 */
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { PaintStroke } from '@shared/domain'
import { Circle, Group, Image as KonvaImage, Layer, Line, Rect, Stage } from 'react-konva'
import type { FloatRect, Point } from './cropMath'
import { StageRoot } from './CropStage.styled'
import type { Size } from './geometry'
import { renderAdjusted, type AdjustParams } from './previewCanvas'

export interface CropStageProps {
  image: HTMLImageElement | null
  /** Source pixel size of the image (unrotated). */
  source: Size
  /** Preview rotation in degrees clockwise. */
  rotation: number
  adjust: AdjustParams
  /** View pixels per image pixel. */
  scale: number
  /** Selection in image pixels. */
  selection: FloatRect | null
  /** White paint, in source pixels. */
  strokes: readonly PaintStroke[]
  /** Brush diameter in image pixels: a ring of that size follows the mouse; null when not painting. */
  brush: number | null
  onPress: (point: Point) => void
  onMove: (point: Point) => void
  onRelease: () => void
}

const HANDLE = 8

function usePreviewCanvas(
  image: HTMLImageElement | null,
  source: Size,
  scale: number,
  adjust: AdjustParams
): HTMLCanvasElement | null {
  const { bright, contrast } = adjust
  return useMemo(() => {
    if (image === null || scale <= 0) return null
    return renderAdjusted(image, source.width * scale, source.height * scale, { bright, contrast })
  }, [image, source.width, source.height, scale, bright, contrast])
}

function Overlay({ rect, scale, view }: { rect: FloatRect; scale: number; view: Size }) {
  const x = rect.x * scale
  const y = rect.y * scale
  const w = rect.w * scale
  const h = rect.h * scale
  const dim = { fill: 'rgba(0,0,0,0.45)', listening: false }
  const corners: Point[] = [
    { x, y },
    { x: x + w, y },
    { x, y: y + h },
    { x: x + w, y: y + h }
  ]
  return (
    <Layer listening={false}>
      <Rect x={0} y={0} width={view.width} height={y} {...dim} />
      <Rect x={0} y={y + h} width={view.width} height={view.height - y - h} {...dim} />
      <Rect x={0} y={y} width={x} height={h} {...dim} />
      <Rect x={x + w} y={y} width={view.width - x - w} height={h} {...dim} />
      <Rect x={x} y={y} width={w} height={h} stroke="#ffffff" strokeWidth={1} />
      <Rect x={x} y={y} width={w} height={h} stroke="#000000" strokeWidth={1} dash={[4, 4]} />
      {corners.map((c) => (
        <Rect
          key={`${String(c.x)}-${String(c.y)}`}
          x={c.x - HANDLE / 2}
          y={c.y - HANDLE / 2}
          width={HANDLE}
          height={HANDLE}
          fill="#ffffff"
          stroke="#000000"
          strokeWidth={1}
        />
      ))}
    </Layer>
  )
}

/** The strokes, inside the group that turns with the picture (its origin is the picture centre), cut at the picture's edges as when saved. */
function Paint({ strokes, source, scale }: { strokes: readonly PaintStroke[]; source: Size; scale: number }) {
  return (
    <Group
      x={(-source.width * scale) / 2}
      y={(-source.height * scale) / 2}
      scaleX={scale}
      scaleY={scale}
      clip={{ x: 0, y: 0, width: source.width, height: source.height }}
    >
      {strokes.map(({ size, points }, i) =>
        points.length === 2 ? (
          <Circle key={i} x={points[0]} y={points[1]} radius={size / 2} fill="#ffffff" />
        ) : (
          <Line key={i} points={points} stroke="#ffffff" strokeWidth={size} lineCap="round" lineJoin="round" />
        )
      )}
    </Group>
  )
}

function BrushRing({ at, radius }: { at: Point; radius: number }) {
  return (
    <Layer listening={false}>
      <Circle x={at.x} y={at.y} radius={radius} stroke="#ffffff" strokeWidth={1} />
      <Circle x={at.x} y={at.y} radius={radius + 1} stroke="#000000" strokeWidth={1} />
    </Layer>
  )
}

export default function CropStage(props: CropStageProps) {
  const { image, source, rotation, adjust, scale, selection, strokes, brush, onPress, onMove, onRelease } = props
  const wrapper = useRef<HTMLDivElement>(null)
  /** Mouse position in pixels of the previewed image, for the brush ring. */
  const [hover, setHover] = useState<Point | null>(null)
  const view: Size = {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale))
  }
  const preview = usePreviewCanvas(image, source, scale, adjust)

  const toPoint = (event: PointerEvent<HTMLDivElement>): Point => {
    const box = wrapper.current?.getBoundingClientRect()
    return { x: (event.clientX - (box?.left ?? 0)) / scale, y: (event.clientY - (box?.top ?? 0)) / scale }
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    onPress(toPoint(event))
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (brush !== null) setHover(toPoint(event))
    if (event.buttons === 1) onMove(toPoint(event))
  }

  return (
    <StageRoot
      ref={wrapper}
      data-testid="crop-stage"
      style={{ width: view.width, height: view.height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onRelease}
      onPointerCancel={onRelease}
      onPointerLeave={() => setHover(null)}
    >
      <Stage width={view.width} height={view.height}>
        <Layer listening={false}>
          <Rect x={0} y={0} width={view.width} height={view.height} fill="#000000" />
          {preview !== null && (
            <Group x={view.width / 2} y={view.height / 2} rotation={rotation}>
              <KonvaImage
                image={preview}
                x={-preview.width / 2}
                y={-preview.height / 2}
                width={preview.width}
                height={preview.height}
              />
              <Paint strokes={strokes} source={source} scale={scale} />
            </Group>
          )}
        </Layer>
        {selection !== null && <Overlay rect={selection} scale={scale} view={view} />}
        {brush !== null && hover !== null && (
          <BrushRing at={{ x: hover.x * scale, y: hover.y * scale }} radius={(brush * scale) / 2} />
        )}
      </Stage>
    </StageRoot>
  )
}
