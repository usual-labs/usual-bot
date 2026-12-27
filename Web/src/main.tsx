import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from '@/App'
// Running routines reach the sidebar only if this loads before a gateway starts.
import '@/model/profile/ProfileFeatures'
import { apply as applyAppearance } from '@/theme/appearance'
// The installable app and Web Push: the service worker, and the browser's install prompt, which comes early.
import { registerServiceWorker } from '@/features/notifications/pwa'
import { isDesktop } from '@/lib/desktop'
import './styles.css'

applyAppearance()
// Usual Bot Desktop gets no Web Push and its server is always there, so it needs no service worker.
if (isDesktop) document.documentElement.classList.add('desktop-app')
else registerServiceWorker()
// A browser stops a hidden tab's loops itself; a hidden Electron window still ticks them. A window
// you aren't using steps them instead of drawing 60 frames a second (styles.css).
const markSeen = () => {
  document.documentElement.classList.toggle('page-hidden', document.visibilityState === 'hidden')
  document.documentElement.classList.toggle('window-inactive', !document.hasFocus())
}
markSeen()
document.addEventListener('visibilitychange', markSeen)
window.addEventListener('focus', markSeen)
window.addEventListener('blur', markSeen)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
)
