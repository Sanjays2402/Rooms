import '@fontsource-variable/instrument-sans'
import '@fontsource-variable/shantell-sans'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { api } from './lib/api'

api.then((a) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App api={a} />
    </StrictMode>,
  ),
)
