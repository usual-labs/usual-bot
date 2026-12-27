import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from '@/App'
// Running routines reach the sidebar only if this loads before a gateway starts.
import '@/model/profile/ProfileFeatures'
import { apply as applyAppearance } from '@/theme/appearance'
// The installable app and Web Push: the service worker, and the browser's install prompt, which comes early.
import { registerServiceWorker } from '@/features/notifications/pwa'
import { desktopTrials, isDesktop, isDesktopExtraWindow } from '@/lib/desktop'
import { isOwnWindow } from '@/lib/ownWindow'
import { page } from '@/lib/page'
import { otherPages } from '@/model/gateway/otherPages'
import './styles.css'

applyAppearance()
// Usual Bot Desktop gets no Web Push and its server is always there, so it needs no service worker.
if (isDesktop) document.documentElement.classList.add('desktop-app')
else registerServiceWorker()
// A chat in a window of its own is laid out as the wide page, and leaves alerts to the main one.
document.documentElement.classList.toggle('own-window', isOwnWindow())
if (!isDesktopExtraWindow) {
  otherPages.start(isOwnWindow())
  page.onLeaving(() => otherPages.stop())
}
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

// Usual Bot Desktop's log starts with the page; its small windows have a page of their own instead of the chats.
if (desktopTrials) void import('@/features/trials/watching').then(({ startWatching }) => startWatching(desktopTrials!))
const DesktopWindow = isDesktopExtraWindow ? lazy(() => import('@/features/trials/DesktopWindow')) : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {DesktopWindow ? (
      <Suspense>
        <DesktopWindow />
      </Suspense>
    ) : (
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )}
  </StrictMode>
)
