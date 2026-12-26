import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { createAppStore } from '../store/store'
import { record, snapshot } from '../testing/fixtures'

function firstImagePanel(): HTMLElement {
  const panel = screen.getAllByTestId('image-panel')[0]
  if (panel === undefined) throw new Error('no image panel')
  return panel
}
/** Shift+click on the first image: opens the edit dialog. */
function shiftClickImage(): void {
  fireEvent.click(firstImagePanel(), { shiftKey: true })
}

async function pickMenuItem(name: string): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Menu' }))
  await userEvent.click(await screen.findByRole('menuitem', { name }))
}

vi.mock('react-konva', () => ({
  Circle: () => null,
  Line: () => null,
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

  it('F moves the current image to train and the next one takes its place', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    await userEvent.keyboard('f')
    await waitFor(() => expect(api().moveImage).toHaveBeenCalledWith({ name: 'a.jpg', to: 'train' }))
    expect(await screen.findByText(/b\.jpg\s+\[pending\]\s+1\/2/)).toBeInTheDocument()
  })

  it('Enter and a plain click on the image do not open the edit dialog', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    await userEvent.keyboard('{Enter}')
    fireEvent.click(firstImagePanel())
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/Edit label/)).not.toBeInTheDocument()
  })

  it('Shift+click on the image opens the edit dialog, where triage keys are off, and Esc cancels', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    shiftClickImage()
    expect(await screen.findByText(/Edit label: a\.jpg/)).toBeInTheDocument()
    expect(screen.getByText(/Class keys also used by triage/)).toBeInTheDocument()
    await userEvent.keyboard('z')
    expect(api().moveImage).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText(/Edit label/)).not.toBeInTheDocument())
  })

  it('Hide analysis and filters removes both, keeps the filters active, and Show brings them back', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    expect(screen.getByTestId('stats-panel')).toBeInTheDocument()
    await pickMenuItem('Hide analysis and filters')
    expect(screen.queryByTestId('stats-panel')).not.toBeInTheDocument()
    expect(screen.queryByTestId('filter-bar')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    // the menu button must not keep focus: Space is "next image", not "press the button again"
    await userEvent.keyboard(' ')
    expect(await screen.findByText(/b\.jpg\s+\[pending\]\s+2\/3/)).toBeInTheDocument()
    expect(screen.queryByTestId('stats-panel')).not.toBeInTheDocument()
    await pickMenuItem('Show analysis and filters')
    expect(screen.getByTestId('stats-panel')).toBeInTheDocument()
    expect(screen.getByTestId('filter-count')).toHaveTextContent('3 of 4 images')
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
    shiftClickImage()
    expect(await screen.findByRole('slider', { name: 'Zoom' })).toBeInTheDocument()
    expect(screen.getByTestId('zoom-label')).toHaveTextContent('Zoom 100%')
    // Ctrl + wheel is taken for zoom (no page scroll/zoom); a plain wheel still scrolls
    const scroll = screen.getByTestId('edit-scroll')
    expect(fireEvent.wheel(scroll, { deltaY: -100, ctrlKey: true })).toBe(false)
    expect(fireEvent.wheel(scroll, { deltaY: -100 })).toBe(true)
  })

  it('in the edit dialog F sends the image to train once (no save when unchanged), even if held', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    api().moveImage.mockResolvedValue(record('a.jpg', 'train', [], [], 1))
    shiftClickImage()
    await screen.findByText(/Edit label: a\.jpg/)
    await userEvent.keyboard('{f>3/}')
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
    shiftClickImage()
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

/** jsdom never loads images: this one "loads" right after `src` is set, as a 100x60 picture. */
class LoadingImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  naturalWidth = 100
  naturalHeight = 60
  width = 100
  height = 60
  private url = ''
  get src(): string {
    return this.url
  }
  set src(value: string) {
    this.url = value
    setTimeout(() => this.onload?.(), 0)
  }
}

describe('EditDialog class map', () => {
  afterEach(() => window.localStorage.clear())

  it('Ctrl+H and the button hide and show the class map, and the choice is kept for the next image', async () => {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    shiftClickImage()
    expect(await screen.findByTestId('edit-class-panel')).toBeInTheDocument()
    await userEvent.keyboard('{Control>}h{/Control}')
    expect(screen.queryByTestId('edit-class-panel')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show class map (Ctrl+H)' }))
    expect(screen.getByTestId('edit-class-panel')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide class map (Ctrl+H)' }))
    expect(screen.queryByTestId('edit-class-panel')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText(/Edit label/)).not.toBeInTheDocument())
    shiftClickImage()
    await screen.findByText(/Edit label: a\.jpg/)
    expect(screen.queryByTestId('edit-class-panel')).not.toBeInTheDocument()
  })
})

describe('EditDialog crop', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', LoadingImage)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function openEdit(): Promise<void> {
    setup()
    await screen.findByText(/a\.jpg\s+\[pending\]/)
    shiftClickImage()
    await screen.findByText(/Edit label: a\.jpg/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crop (Ctrl+X)' })).toBeEnabled())
  }
  const cropTitle = () => screen.queryByRole('heading', { name: 'Crop a.jpg' })

  it('shows the Crop (Ctrl+X) button and the Ctrl+X hint', async () => {
    await openEdit()
    expect(screen.getByText(/Ctrl\+X crops/)).toBeInTheDocument()
  })

  it('the button opens the crop dialog and Esc closes only the crop dialog', async () => {
    await openEdit()
    await userEvent.click(screen.getByRole('button', { name: 'Crop (Ctrl+X)' }))
    expect(await screen.findByRole('dialog', { name: 'Crop a.jpg' })).toBeInTheDocument()
    expect(screen.getByText('Brightness: 0')).toBeInTheDocument()
    expect(screen.getByText('Contrast: 1.00')).toBeInTheDocument()
    expect(screen.getByText('Rotation: 0°')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(cropTitle()).not.toBeInTheDocument())
    expect(screen.getByText(/Edit label: a\.jpg/)).toBeInTheDocument()
    expect(api().editImage).not.toHaveBeenCalled()
  })

  it('Ctrl+X opens the crop dialog; Apply without changes edits nothing', async () => {
    await openEdit()
    await userEvent.keyboard('{Control>}x{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Crop a.jpg' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apply (Enter)' }))
    await waitFor(() => expect(cropTitle()).not.toBeInTheDocument())
    expect(api().editImage).not.toHaveBeenCalled()
    expect(screen.getByText(/Edit label: a\.jpg/)).toBeInTheDocument()
  })

  it('Apply sends the adjustment through editImage and the edit dialog stays open', async () => {
    await openEdit()
    api().editImage.mockResolvedValue(record('a.jpg', 'pending', [], [], 1))
    await userEvent.keyboard('{Control>}x{/Control}')
    await screen.findByRole('dialog', { name: 'Crop a.jpg' })
    const brightness = screen.getByRole('slider', { name: /Brightness/ })
    fireEvent.change(brightness, { target: { value: '50' } })
    expect(await screen.findByText('Brightness: 50')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apply (Enter)' }))
    await waitFor(() =>
      expect(api().editImage).toHaveBeenCalledWith({
        name: 'a.jpg',
        edit: { crop: null, bright: 50 / 255, contrast: null, transpose: null }
      })
    )
    expect(api().saveLabel).not.toHaveBeenCalled()
    expect(api().editImage).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(cropTitle()).not.toBeInTheDocument())
    expect(await screen.findByText(/Edit label: a\.jpg/)).toBeInTheDocument()
  })

  it('Paint white sends the strokes, Ctrl+Z removes the last one and Enter applies', async () => {
    await openEdit()
    api().editImage.mockResolvedValue(record('a.jpg', 'pending', [], [], 1))
    await userEvent.keyboard('{Control>}x{/Control}')
    await screen.findByRole('dialog', { name: 'Crop a.jpg' })
    const stage = screen.getByTestId('crop-stage')
    const stroke = () => {
      fireEvent.pointerDown(stage, { button: 0, buttons: 1, clientX: 40, clientY: 40 })
      fireEvent.pointerMove(stage, { buttons: 1, clientX: 90, clientY: 40 })
      fireEvent.pointerUp(stage, { button: 0 })
    }
    expect(screen.getByRole('button', { name: 'Undo stroke (Ctrl+Z)' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Paint white' }))
    stroke()
    stroke()
    // painting draws no crop rectangle
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeDisabled()
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(api().undo).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(api().editImage).toHaveBeenCalledTimes(1))
    const { edit } = api().editImage.mock.calls[0][0]
    expect(edit).toMatchObject({ crop: null, bright: null, contrast: null, transpose: null })
    expect(edit.paint).toHaveLength(1)
    expect(edit.paint[0].points).toHaveLength(4)
  })
})
