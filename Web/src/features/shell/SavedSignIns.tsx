/**
 * The Mac app seals its saved sign-ins with a key in the Mac's Keychain (Desktop/src/keychain.ts).
 * macOS can ask before handing the key over, and that prompt is out of the page's sight: these say
 * what it's waiting for, and what to do when the sign-ins can't be opened. The web never shows them.
 */
import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { desktop } from '@/lib/desktop'
import type { SavedSignInLock } from '@shared/api'

export const keychainWords = {
  waitingTitle: 'macOS is asking about your Keychain',
  waiting:
    'Usual Bot keeps your saved sign-in encrypted with a key in your Keychain, and macOS is asking whether this copy of Usual Bot may use it. Enter your Mac’s password in that window and choose Always Allow. It asks again after each new build of the app.',
  denied: {
    title: 'Your saved sign-in is locked',
    line: 'macOS didn’t let Usual Bot use its key in your Keychain, so it can’t open your saved sign-in. Nothing was lost: open Usual Bot again to be asked again, and choose Always Allow.',
    retry: 'Ask Again',
    startOver: 'Sign In Without Saving',
    startOverLine: 'Your saved sign-in stays as it is. A new one lasts until you quit, because it can’t be saved without the key.'
  },
  unreadable: {
    title: 'Usual Bot can’t read your saved sign-in',
    line: 'Its file is damaged, or it was saved with a Keychain key this Mac no longer has.',
    startOver: 'Sign In Again',
    startOverLine: 'The old file is kept beside the new one in Usual Bot’s data folder.'
  }
}

/** Whether the app is waiting on the Keychain: it says so once a read takes longer than a moment. */
function useKeychainWaiting(): boolean {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (!desktop) return
    let live = true
    void desktop.keychainWaiting().then((now) => live && setWaiting(now))
    const stop = desktop.onKeychainWaiting(setWaiting)
    return () => {
      live = false
      stop()
    }
  }, [])
  return waiting
}

/** Over everything while macOS's prompt is up; the window stays usable around it, and Quit works. */
export function KeychainWait() {
  const waiting = useKeychainWaiting()
  if (!waiting) return null
  return (
    <div role="alertdialog" aria-labelledby="keychain-wait-title" aria-describedby="keychain-wait-line" className="desktop-drag fixed inset-0 z-50 grid place-items-center bg-window/95 px-6">
      <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
        <KeyRound aria-hidden="true" className="size-10 text-secondary-ink" />
        <h1 id="keychain-wait-title" className="text-[22px] font-semibold text-ink">
          {keychainWords.waitingTitle}
        </h1>
        <p id="keychain-wait-line" className="text-[15px] text-secondary-ink">
          {keychainWords.waiting}
        </p>
      </div>
    </div>
  )
}

/** In place of the app when the saved sign-ins couldn't be opened. */
export function SavedSignInsLocked({ reason, onStartedOver }: { reason: SavedSignInLock; onStartedOver: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const words = reason === 'denied' ? keychainWords.denied : keychainWords.unreadable
  const startOver = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await api.startOverSavedSignIns()
      onStartedOver()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <main className="desktop-drag grid min-h-full place-items-center bg-window px-4 py-10">
      <div className="flex w-full max-w-[420px] flex-col items-center gap-5 text-center">
        <KeyRound aria-hidden="true" className="size-10 text-secondary-ink" />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[22px] font-semibold text-ink">{words.title}</h1>
          <p className="text-[15px] text-secondary-ink">{words.line}</p>
        </div>
        <div className="flex flex-col items-center gap-2">
          {reason === 'denied' && desktop && (
            <Button type="button" onClick={() => desktop?.relaunch()} disabled={busy}>
              {keychainWords.denied.retry}
            </Button>
          )}
          <Button type="button" variant={reason === 'denied' ? 'outline' : 'default'} onClick={() => void startOver()} disabled={busy}>
            {words.startOver}
          </Button>
          <p className="text-[13px] text-secondary-ink">{words.startOverLine}</p>
          {problem && (
            <p role="alert" className="text-[13px] text-danger">
              {problem}
            </p>
          )}
        </div>
      </div>
    </main>
  )
}
