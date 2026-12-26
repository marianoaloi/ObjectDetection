/**
 * "Create database": pick the dataset folder and a config.config (class names + ONNX model), run the
 * model over every image and open the result. While it runs the dialog only closes through Cancel.
 */
import { useEffect, useState } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import LinearProgress from '@mui/material/LinearProgress'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import type { CreateProgress, ModelConfig } from '@shared/ipc'
import { errorMessage } from '../features/notifications/notificationsSlice'
import { CONFIG_FILTER, openCreated } from '../features/review/thunks'
import { useAppDispatch, useAppSelector } from '../store/hooks'

/** The defaults of compare_labels.py. */
const DEFAULT_CONF = '0.25'
const DEFAULT_IOU = '0.5'

/** A threshold typed by the user, or null when it is not a number from 0.01 to 1. */
function threshold(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && n >= 0.01 && n <= 1 ? n : null
}

/** "about 3 min left", from the speed so far; empty until it means something. */
function remaining(progress: CreateProgress, startedAt: number): string {
  if (progress.done < 5) return ''
  const seconds = ((Date.now() - startedAt) / progress.done) * (progress.total - progress.done) / 1000
  return seconds < 60 ? ' · less than 1 min left' : ` · about ${String(Math.round(seconds / 60))} min left`
}

interface PathRowProps {
  label: string
  title: string
  value: string | null
  disabled: boolean
  onPick: () => void
}

function PathRow({ label, title, value, disabled, onPick }: PathRowProps) {
  return (
    <Box title={title} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Button variant="outlined" disabled={disabled} onClick={onPick} sx={{ minWidth: 150 }}>{label}</Button>
      <Typography sx={{ wordBreak: 'break-all' }} color={value === null ? 'text.secondary' : 'text.primary'}>
        {value ?? 'not chosen'}
      </Typography>
    </Box>
  )
}

export default function CreateDatabaseDialog({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch()
  const openRoot = useAppSelector((s) => s.dataset.root)
  const openConfig = useAppSelector((s) => s.dataset.classSet?.configPath ?? null)
  const [root, setRoot] = useState(openRoot)
  const [configPath, setConfigPath] = useState(openConfig)
  /** Counts the picks, so choosing the same file again reads it again (it may have been corrected). */
  const [reads, setReads] = useState(0)
  const [config, setConfig] = useState<ModelConfig | null>(null)
  const [conf, setConf] = useState(DEFAULT_CONF)
  const [iou, setIou] = useState(DEFAULT_IOU)
  const [error, setError] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [progress, setProgress] = useState<CreateProgress | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const running = startedAt !== null
  const confValue = threshold(conf)
  const iouValue = threshold(iou)

  useEffect(() => window.api.onCreateProgress(setProgress), [])
  useEffect(() => {
    if (configPath === null) return undefined
    let current = true
    setConfig(null)
    window.api.readModelConfig(configPath).then(
      (read) => { if (current) setConfig(read) },
      (e: unknown) => { if (current) setError(errorMessage(e)) }
    )
    return () => { current = false }
  }, [configPath, reads])

  const pick = async (choose: () => Promise<string | null>, set: (path: string) => void): Promise<void> => {
    try {
      const path = await choose()
      if (path === null) return
      setError(null)
      set(path)
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
  }
  const start = async (): Promise<void> => {
    if (root === null || configPath === null || confValue === null || iouValue === null) return
    setError(null)
    setProgress(null)
    setCancelling(false)
    setStartedAt(Date.now())
    try {
      const result = await window.api.createDatabase({ root, configPath, conf: confValue, iouThr: iouValue })
      if (result !== null) {
        onClose()
        void dispatch(openCreated(root, configPath, result))
        return
      }
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
    setStartedAt(null)
  }
  const cancel = (): void => {
    if (!running) onClose()
    else {
      setCancelling(true)
      void window.api.cancelCreateDatabase()
    }
  }
  const ready = root !== null && config !== null && confValue !== null && iouValue !== null

  return (
    <Dialog open onClose={() => { if (!running) onClose() }} maxWidth="md" fullWidth disableRestoreFocus aria-labelledby="create-db-title">
      <DialogTitle id="create-db-title">Create database</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Typography color="text.secondary">
          Runs the ONNX model over every image and compares what it finds with the labels (GT). The result is saved in
          compare_results.db in the dataset folder; if the file exists, a new run is added and the old ones are kept.
        </Typography>
        <PathRow label="Dataset folder…" title="The folder that contains images and labels" value={root} disabled={running}
          onPick={() => void pick(() => window.api.pickFolder('Dataset folder (with images/ and labels/)'), setRoot)} />
        <PathRow label="config.config…" title="The file with the class names and the ONNX model (onnxModel)" value={configPath} disabled={running}
          onPick={() => void pick(() => window.api.pickFile('Choose config.config', CONFIG_FILTER), (path) => {
            setConfigPath(path)
            setReads((n) => n + 1)
          })} />
        {config !== null && (
          <Box data-testid="model-config" sx={{ pl: 1, borderLeft: 2, borderColor: 'divider' }}>
            <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>Model: {config.modelPath}</Typography>
            <Typography variant="body2">{config.classNames.length} classes: {config.classNames.join(', ')}</Typography>
          </Box>
        )}
        <Box sx={{ display: 'flex', gap: 2, pt: 0.5 }}>
          <TextField label="Confidence" value={conf} disabled={running} error={confValue === null}
            title="Ignore detections below this confidence (0.01 to 1)" helperText={confValue === null ? '0.01 to 1' : undefined}
            onChange={(e) => setConf(e.target.value)} />
          <TextField label="IoU" value={iou} disabled={running} error={iouValue === null}
            title="Minimum overlap for a detection to match a label box (0.01 to 1)" helperText={iouValue === null ? '0.01 to 1' : undefined}
            onChange={(e) => setIou(e.target.value)} />
        </Box>
        {running && (
          <Box>
            <LinearProgress
              aria-label="Progress"
              variant={progress === null || progress.done === 0 ? 'indeterminate' : 'determinate'}
              value={progress === null || progress.total === 0 ? 0 : (100 * progress.done) / progress.total}
            />
            <Typography variant="caption">
              {cancelling ? 'Cancelling…'
                : progress === null || progress.done === 0 ? 'Loading the model…'
                  : `${String(progress.done)} of ${String(progress.total)} images${remaining(progress, startedAt)}`}
            </Typography>
          </Box>
        )}
        {error !== null && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={cancel} disabled={cancelling && running} title={running ? 'Stop; nothing is saved' : 'Close without creating anything'}>
          Cancel
        </Button>
        <Button variant="contained" disabled={!ready || running} onClick={() => void start()}
          title="Detect all the images, save the comparison and open it">
          Create
        </Button>
      </DialogActions>
    </Dialog>
  )
}
