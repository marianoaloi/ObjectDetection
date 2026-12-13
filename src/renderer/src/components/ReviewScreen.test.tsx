import { render, screen, waitFor } from '@testing-library/react'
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

  it('shows main error messages as a toast', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockRejectedValue(new Error('Cannot move: destination already exists'))
    await userEvent.keyboard('d')
    expect(await screen.findByText(/destination already exists/)).toBeInTheDocument()
  })
})
