import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from '@/App'
// Running routines reach the sidebar only if this loads before a gateway starts.
import '@/model/profile/ProfileFeatures'
import { apply as applyAppearance } from '@/theme/appearance'
import './styles.css'

applyAppearance()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
)
