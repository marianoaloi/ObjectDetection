/**
 * Image plus boxes drawn with react-konva. Optional pointer interaction (used by the edit dialog):
 * pointer capture on the wrapper reports image-normalized points, so drags survive leaving the image.
 */
import { useRef, type PointerEvent } from 'react'
import { Group, Image as KonvaImage, Label, Layer, Rect, Stage, Tag, Text } from 'react-konva'
import { StageRoot } from './BoxStage.styled'
import { toViewRect, type Shape } from './shapes'

export interface NormPoint {
  x: number
  y: number
}

export interface BoxStageProps {
  image: HTMLImageElement | null
  /** Displayed size in px (already fitted). */
  width: number
  height: number
  shapes: readonly Shape[]
  /** Normalized rectangle (x1,y1,x2,y2) being drawn. */
  pending?: { x1: number; y1: number; x2: number; y2: number } | null
  selectedId?: string | null
  onPress?: (point: NormPoint) => void
  onMove?: (point: NormPoint) => void
  onRelease?: () => void
  onShapeClick?: (id: string) => void
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

export default function BoxStage(props: BoxStageProps) {
  const { image, width, height, shapes, pending, selectedId, onPress, onMove, onRelease, onShapeClick } = props
  const wrapper = useRef<HTMLDivElement>(null)
  const interactive = onPress !== undefined

  const toPoint = (e: PointerEvent<HTMLDivElement>): NormPoint => {
    const rect = wrapper.current?.getBoundingClientRect()
    return {
      x: clamp01((e.clientX - (rect?.left ?? 0)) / Math.max(1, width)),
      y: clamp01((e.clientY - (rect?.top ?? 0)) / Math.max(1, height))
    }
  }
  return (
    <StageRoot
      ref={wrapper}
      data-testid="box-stage"
      $interactive={interactive}
      style={{ width, height }}
      onPointerDown={(e) => {
        if (!interactive || e.button !== 0) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        onPress?.(toPoint(e))
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) onMove?.(toPoint(e))
      }}
      onPointerUp={() => onRelease?.()}
      onPointerCancel={() => onRelease?.()}
    >
      <Stage width={width} height={height}>
        <Layer listening={false}>
          <Rect x={0} y={0} width={width} height={height} fill="#000000" />
          {image !== null && <KonvaImage image={image} x={0} y={0} width={width} height={height} />}
        </Layer>
        <Layer listening={onShapeClick !== undefined}>
          {shapes.map((shape) => {
            const r = toViewRect(shape.box, width, height)
            const selected = shape.id === selectedId
            const click = onShapeClick === undefined ? undefined : () => onShapeClick(shape.id)
            return (
              <Group key={shape.id}>
                <Rect
                  x={r.x}
                  y={r.y}
                  width={r.w}
                  height={r.h}
                  stroke={selected ? '#ffffff' : shape.color}
                  strokeWidth={selected ? shape.strokeWidth + 1 : shape.strokeWidth}
                  dash={shape.dashed ? [6, 4] : undefined}
                  onClick={click}
                />
                {shape.tag !== null && (
                  <Label x={r.x} y={shape.tagBelow === true ? Math.min(height - 16, r.y + r.h) : Math.max(0, r.y - 16)} onClick={click}>
                    <Tag fill={shape.color} />
                    <Text text={shape.tag} fontSize={12} padding={2} fill="#000000" />
                  </Label>
                )}
              </Group>
            )
          })}
          {pending != null && (
            <Rect
              x={Math.min(pending.x1, pending.x2) * width}
              y={Math.min(pending.y1, pending.y2) * height}
              width={Math.abs(pending.x2 - pending.x1) * width}
              height={Math.abs(pending.y2 - pending.y1) * height}
              stroke="#ffffff"
              dash={[4, 4]}
              strokeWidth={2}
            />
          )}
        </Layer>
      </Stage>
    </StageRoot>
  )
}
