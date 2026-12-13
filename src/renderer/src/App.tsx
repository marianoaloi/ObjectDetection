import { useEffect } from 'react'
import NotificationsHost from './features/notifications/NotificationsHost'
import { restoreSession } from './features/review/thunks'
import ReviewScreen from './components/ReviewScreen'
import { useAppDispatch } from './store/hooks'

export default function App() {
  const dispatch = useAppDispatch()
  useEffect(() => {
    void dispatch(restoreSession())
  }, [dispatch])
  return (
    <>
      <ReviewScreen />
      <NotificationsHost />
    </>
  )
}
