import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { describe, expect, it, vi } from 'vitest'
import App from '../App'
import { createAppStore } from '../store/store'
import { record, snapshot } from '../testing/fixtures'

vi.mock('react-konva', () => ({
  Stage: () => null, Layer: () => null, Rect: () => null, Group: () => null,
  Image: () => null, Label: () => null, Tag: () => null, Text: () => null
}))

type Mock = ReturnType<typeof vi.fn>
const api = () => window.api as unknown as Record<string, Mock>

function setup() {
  const store = createAppStore()
  api().loadSession.mockResolvedValue({
    root: 'C:\\ds', maloiPath: null, configPath: null, runId: 1, currentName: null,
    filters: { split: 'pending' }, panelCount: 2
  })
  api().openDataset.mockResolvedValue(snapshot())
  render(<Provider store={store}><App /></Provider>)
  return store
}

describe('ReviewScreen', () => {
  it('restores the session and shows the header, stats, filters and description', async () => {
    setup()
    expect(await screen.findByText(/a\.jpg\s+\[pending\]\s+1\/3/)).toBeInTheDocument()
    expect(screen.getByText('Object Detection')).toBeInTheDocument()
    expect(screen.getByTestId('run-info')).toHaveTextContent('best.onnx · conf ≥ 0.25 · IoU ≥ 0.5')
    expect(screen.getByTestId('filter-count')).toHaveTextContent('3 of 4 images')
    expect(screen.getByText('No class')).toBeInTheDocument()
    expect(screen.getByText(/OK → train/)).toBeInTheDocument()
  })

  it('A moves the current image to train and the next one takes its place', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await userEvent.keyboard('a')
    await waitFor(() => expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'train' }))
    expect(await screen.findByText(/b\.jpg\s+\[pending\]\s+1\/2/)).toBeInTheDocument()
  })

  it('Enter opens the edit dialog, where triage keys are off, and Esc cancels', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByText(/Edit label: a\.jpg/)).toBeInTheDocument()
    expect(screen.getByText(/Class keys also used by triage/)).toBeInTheDocument()
    await userEvent.keyboard('f')
    expect(api().moveImage).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText(/Edit label/)).not.toBeInTheDocument())
  })

  it('Hide analysis removes the stats panel and Show analysis brings it back', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    expect(screen.getByTestId('stats-panel')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Hide analysis/ }))
    expect(screen.queryByTestId('stats-panel')).not.toBeInTheDocument()
    expect(screen.getByTestId('filter-count')).toHaveTextContent('3 of 4 images')
    // the clicked button must not keep focus: Space is "next image", not "press the button again"
    await userEvent.keyboard(' ')
    expect(await screen.findByText(/b\.jpg\s+\[pending\]\s+2\/3/)).toBeInTheDocument()
    expect(screen.queryByTestId('stats-panel')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Show analysis/ }))
    expect(screen.getByTestId('stats-panel')).toBeInTheDocument()
  })

  it('triage keys work right after picking a filter option', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    await userEvent.click(screen.getByRole('combobox', { name: 'Sort' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Name' }))
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
    await userEvent.keyboard('h')
    expect(screen.getByRole('checkbox', { name: 'Hide tags (H)' })).toBeChecked()
  })

  it('the edit dialog shows the zoom slider', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('slider', { name: 'Zoom' })).toBeInTheDocument()
    expect(screen.getByTestId('zoom-label')).toHaveTextContent('Zoom 100%')
    // Ctrl + wheel is taken for zoom (no page scroll/zoom); a plain wheel still scrolls
    const scroll = screen.getByTestId('edit-scroll')
    expect(fireEvent.wheel(scroll, { deltaY: -100, ctrlKey: true })).toBe(false)
    expect(fireEvent.wheel(scroll, { deltaY: -100 })).toBe(true)
  })

  it('in the edit dialog A sends the image to train once (no save when unchanged), even if held', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await userEvent.keyboard('{Enter}')
    await screen.findByText(/Edit label: a\.jpg/)
    await userEvent.keyboard('{a>3/}')
    await waitFor(() => expect(screen.queryByText(/Edit label/)).not.toBeInTheDocument())
    expect(api().saveLabel).not.toHaveBeenCalled()
    expect(api().moveImage).toHaveBeenCalledTimes(1)
    expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'train' })
    expect(await screen.findByText(/b\.jpg\s+\[pending\]\s+1\/2/)).toBeInTheDocument()
  })

  it('in the edit dialog Ctrl+D sends the image to test', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockResolvedValue(record('a.jpg', 'test', [], [], 1))
    await userEvent.keyboard('{Enter}')
    await screen.findByText(/Edit label: a\.jpg/)
    await userEvent.keyboard('{Control>}d{/Control}')
    await waitFor(() => expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'test' }))
    expect(api().moveImage).toHaveBeenCalledTimes(1)
  })

  it('shows main error messages as a toast', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockRejectedValue(new Error('Cannot move: destination already exists'))
    await userEvent.keyboard('d')
    expect(await screen.findByText(/destination already exists/)).toBeInTheDocument()
  })
})
