import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { describe, expect, it, vi } from 'vitest'
import type { CreateDatabaseResult, CreateProgress } from '@shared/ipc'
import App from '../App'
import { createAppStore } from '../store/store'
import { snapshot } from '../testing/fixtures'

vi.mock('react-konva', () => ({
  Stage: () => null, Layer: () => null, Rect: () => null, Group: () => null,
  Image: () => null, Label: () => null, Tag: () => null, Text: () => null
}))

const api = () => window.api as unknown as Record<string, ReturnType<typeof vi.fn>>
const MODEL = { classNames: ['one', 'two'], modelPath: 'C:\\m\\best.onnx' }

async function openDialog(): Promise<void> {
  render(<Provider store={createAppStore()}><App /></Provider>)
  await userEvent.click(screen.getByRole('button', { name: 'Menu' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Create database…' }))
  await screen.findByRole('dialog', { name: 'Create database' })
}
async function pickBoth(): Promise<void> {
  api().pickFolder.mockResolvedValue('C:\\new')
  api().pickFile.mockResolvedValue('C:\\m\\config.config')
  api().readModelConfig.mockResolvedValue(MODEL)
  await userEvent.click(screen.getByRole('button', { name: 'Dataset folder…' }))
  await userEvent.click(screen.getByRole('button', { name: 'config.config…' }))
  await screen.findByTestId('model-config')
}
const create = () => screen.getByRole('button', { name: 'Create' })

describe('CreateDatabaseDialog', () => {
  it('works with no dataset open: picks, shows the model, runs with progress and opens the new run', async () => {
    let report: (p: CreateProgress) => void = () => undefined
    let finish: (r: CreateDatabaseResult) => void = () => undefined
    api().onCreateProgress.mockImplementation((fn: typeof report) => { report = fn; return () => undefined })
    api().createDatabase.mockReturnValue(new Promise((r) => { finish = r }))
    api().openDataset.mockResolvedValue(snapshot())
    await openDialog()
    expect(create()).toBeDisabled()
    await pickBoth()
    expect(screen.getByTestId('model-config')).toHaveTextContent('best.onnx2 classes: one, two')
    await userEvent.click(create())
    expect(api().createDatabase).toHaveBeenCalledWith({ root: 'C:\\new', configPath: 'C:\\m\\config.config', conf: 0.25, iouThr: 0.5 })
    act(() => report({ done: 3, total: 10 }))
    expect(screen.getByText('3 of 10 images')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Create database' })).toBeInTheDocument()
    await act(async () => finish({ runId: 4, nImages: 10, warnings: [] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api().openDataset).toHaveBeenCalledWith({ root: 'C:\\new', configPath: 'C:\\m\\config.config', maloiPath: null, runId: 4 })
  })

  it('Cancel stops the run and the dialog can start again', async () => {
    let finish: (r: null) => void = () => undefined
    api().createDatabase.mockReturnValue(new Promise((r) => { finish = r }))
    await openDialog()
    await pickBoth()
    await userEvent.click(create())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api().cancelCreateDatabase).toHaveBeenCalled()
    await act(async () => finish(null))
    expect(create()).toBeEnabled()
    expect(api().openDataset).not.toHaveBeenCalled()
  })

  it('shows why a config cannot be used, and refuses a bad threshold', async () => {
    await openDialog()
    await pickBoth()
    await userEvent.clear(screen.getByLabelText('IoU'))
    await userEvent.type(screen.getByLabelText('IoU'), '5')
    expect(create()).toBeDisabled()
    api().readModelConfig.mockRejectedValue(new Error('The config file has no "onnxModel"'))
    await userEvent.click(screen.getByRole('button', { name: 'config.config…' }))
    expect(await screen.findByText(/no "onnxModel"/)).toBeInTheDocument()
  })
})
