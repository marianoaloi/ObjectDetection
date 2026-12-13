import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { gt } from '../testing/fixtures'
import ZoomClassPanel from './ZoomClassPanel'

const CLASSES = [{ id: 0, name: 'teta', key: 'S' }, { id: 1, name: 'buceta', key: 'D' }, { id: 2, name: 'pemacho' }]

function renderPanel(boxes = [gt('g0', 1, 0.1), gt('g1', 0, 0.3), gt('g2', 1, 0.5), gt('g3', 7, 0.7)]) {
  const handlers = { onHoverGroup: vi.fn(), onHoverBox: vi.fn(), onPickGroup: vi.fn(), onPickBox: vi.fn() }
  render(<ZoomClassPanel boxes={boxes} classes={CLASSES} boxColor="#29b6f6" selectedId="g2" {...handlers} />)
  return handlers
}

describe('ZoomClassPanel', () => {
  it('lists only the classes in the label, alphabetically, with counts, keys and one row per box', () => {
    renderPanel()
    const groups = screen.getAllByTestId('edit-class-item').map((e) => e.textContent)
    expect(groups).toEqual(['#7(1)', 'buceta(2)[D]', 'teta(1)[S]'])
    expect(screen.getAllByTestId('edit-class-subitem')).toHaveLength(4)
    expect(screen.queryByText('pemacho')).not.toBeInTheDocument()
  })
  it('marks the selected box', () => {
    renderPanel()
    const selected = screen.getAllByTestId('edit-class-subitem').filter((e) => e.getAttribute('aria-selected') === 'true')
    expect(selected).toHaveLength(1)
    expect(selected[0]).toHaveTextContent('Box 2')
  })
  it('hover, click and Shift+click report the class or the box', () => {
    const h = renderPanel()
    const buceta = screen.getAllByTestId('edit-class-item')[1] as HTMLElement
    fireEvent.mouseEnter(buceta)
    expect(h.onHoverGroup).toHaveBeenLastCalledWith(1)
    fireEvent.mouseLeave(buceta)
    expect(h.onHoverGroup).toHaveBeenLastCalledWith(null)
    fireEvent.click(buceta, { shiftKey: true })
    expect(h.onPickGroup).toHaveBeenLastCalledWith(1, true)
    const box = screen.getAllByTestId('edit-class-subitem')[2] as HTMLElement
    fireEvent.mouseEnter(box)
    expect(h.onHoverBox).toHaveBeenLastCalledWith('g2')
    fireEvent.click(box)
    expect(h.onPickBox).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'g2' }), false)
  })
  it('the chevron collapses a class without picking it', () => {
    const h = renderPanel()
    fireEvent.click(screen.getAllByRole('button', { name: 'Collapse' })[1] as HTMLElement)
    expect(h.onPickGroup).not.toHaveBeenCalled()
    expect(screen.getAllByTestId('edit-class-subitem')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument()
  })
  it('shows nothing for an empty label', () => {
    renderPanel([])
    expect(screen.queryByTestId('edit-class-panel')).not.toBeInTheDocument()
  })
})
