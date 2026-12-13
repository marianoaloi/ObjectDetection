/** Shows the toast queue as snackbars, one at a time (oldest first). */
import Alert from '@mui/material/Alert'
import Snackbar from '@mui/material/Snackbar'
import { useAppDispatch, useAppSelector } from '../../store/hooks'
import { toastDismissed } from './notificationsSlice'

export default function NotificationsHost() {
  const dispatch = useAppDispatch()
  const current = useAppSelector((state) => state.notifications.queue[0])
  if (current === undefined) return null
  const dismiss = (_event?: unknown, reason?: string): void => {
    if (reason === 'clickaway') return
    dispatch(toastDismissed(current.id))
  }
  return (
    <Snackbar
      key={current.id}
      open
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      autoHideDuration={current.severity === 'error' ? 10000 : 4000}
      onClose={dismiss}
    >
      <Alert severity={current.severity} variant="filled" onClose={() => dismiss()}>
        {current.message}
      </Alert>
    </Snackbar>
  )
}
