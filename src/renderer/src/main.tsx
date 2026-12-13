import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import { Provider } from 'react-redux'
import App from './App'
import { startSessionSaver } from './features/review/sessionSaver'
import { store } from './store/store'
import { theme } from './theme/theme'

const container = document.getElementById('root')
if (!container) throw new Error('index.html is missing the #root element')

startSessionSaver(store)

createRoot(container).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      <Provider store={store}>
        <App />
      </Provider>
    </ThemeProvider>
  </StrictMode>
)
