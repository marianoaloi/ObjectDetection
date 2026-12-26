import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CropDialog from '.'

vi.mock('react-konva', () => ({
  Circle: () => null, Group: () => null, Image: () => null, Layer: () => null, Line: () => null, Rect: () => null, Stage: () => null
}))

describe('CropDialog', () => {
  it.each([45, 90, -90, 180])('keeps the canvas of the image at %i degrees, as the saved file does', (rotation) => {
    const onAccept = vi.fn()
    render(<CropDialog open image={{ url: 'odimg://img/a', width: 800, height: 500 }} onAccept={onAccept} onCancel={vi.fn()} />)
    const stage = screen.getByTestId('crop-stage')
    const before = { width: stage.style.width, height: stage.style.height }
    expect(parseFloat(before.width) / parseFloat(before.height)).toBeCloseTo(1.6, 1)
    fireEvent.change(screen.getByRole('slider', { name: /Rotation/ }), { target: { value: String(rotation) } })
    expect(screen.getByText(`Rotation: ${String(rotation)}°`)).toBeInTheDocument()
    expect({ width: stage.style.width, height: stage.style.height }).toEqual(before)
    fireEvent.click(screen.getByRole('button', { name: 'Apply (Enter)' }))
    expect(onAccept).toHaveBeenCalledWith({ crop: null, bright: null, contrast: null, transpose: -rotation })
  })
})
