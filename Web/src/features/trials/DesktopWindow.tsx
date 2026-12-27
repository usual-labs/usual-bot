/**
 * The page of Usual Bot Desktop's own small windows: Trials, the ⌥Space panel and push to talk's
 * pill (main.tsx shows it instead of the chats). They have no gateway of their own: what they show
 * and send goes through the main window (desk.ts).
 */
import { useEffect, useState } from 'react'
import { QuickPanel } from '@/features/trials/QuickPanel'
import { TalkPill } from '@/features/trials/TalkPill'
import { TrialsWindow } from '@/features/trials/TrialsWindow'
import { TooltipProvider } from '@/components/ui/tooltip'
import { desktopTrials } from '@/lib/desktop'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'
import { AppProvider } from '@/model/react'
import { apply as applyAppearance } from '@/theme/appearance'
import './desktopWindow.css'

/** Avatars ask the app for a Bot's own picture; here the main window sends them, and there is no app. */
class NoApp extends Observable {
  readonly active = null
}

export default function DesktopWindow() {
  const [app] = useState(() => new NoApp() as unknown as AppModel)
  const kind = desktopTrials?.window
  useEffect(() => {
    document.documentElement.classList.toggle('clear-window', kind !== 'trials')
    // These stay open behind the others, so a choice made in Settings has to reach them.
    const chosen = (event: StorageEvent) => event.key === 'usualbot.appearance' && applyAppearance()
    window.addEventListener('storage', chosen)
    return () => window.removeEventListener('storage', chosen)
  }, [kind])
  if (!desktopTrials) return null
  return (
    <AppProvider app={app}>
      <TooltipProvider delayDuration={500}>
        {kind === 'trials' && <TrialsWindow bridge={desktopTrials} />}
        {kind === 'quick' && <QuickPanel bridge={desktopTrials} />}
        {kind === 'talk' && <TalkPill />}
      </TooltipProvider>
    </AppProvider>
  )
}
