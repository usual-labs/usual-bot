/** What a trial needs switched on or run, below its steps. */
import { useEffect, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { SettingsPicker } from '@/features/settings/parts'
import { permissionWords } from '@/features/trials/permissionWords'
import { rehearseMove } from '@/features/trials/rehearsal'
import { talkKey, talkKeyChoices } from '@/features/trials/talkKeys'
import type { DesktopTalkKey, DesktopTalkStatus, DesktopTrials, DesktopUpdate } from '@shared/desktopTrials'

const box = 'rounded-lg border border-border'

/** Push to talk's key in other apps. Choosing one is what first needs Input Monitoring. */
export function TalkParts({ bridge }: { bridge: DesktopTrials }) {
  const [key, setKey] = useState<DesktopTalkKey | null>(() => talkKey.get()?.value ?? null)
  const [status, setStatus] = useState<DesktopTalkStatus | null>(null)
  const [asked, setAsked] = useState(false)

  const choose = async (value: DesktopTalkKey | null) => {
    setKey(value)
    talkKey.set(value)
    setStatus(await bridge.chooseTalkKey(value))
  }
  useEffect(() => {
    // How it stands now, and again when you come back from System Settings.
    const look = () => {
      const chosen = talkKey.get()?.value
      if (chosen) void bridge.chooseTalkKey(chosen).then(setStatus)
    }
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [bridge])
  const allow = async () => {
    const allowed = await bridge.allow('inputMonitoring')
    setAsked(true)
    if (allowed && key) setStatus(await bridge.chooseTalkKey(key))
  }

  return (
    <div className={box}>
      <SettingsPicker label="Hold to talk, in any app" value={key ?? ''} choices={[{ value: '', label: 'Off' }, ...talkKeyChoices]} onChange={(value) => void choose(value === '' ? null : (value as DesktopTalkKey))} />
      {key && status === 'needsPermission' && (
        <div role="status" className="flex flex-col items-start gap-2 px-3.5 pb-3">
          <p>{permissionWords('inputMonitoring', asked)}</p>
          <Button size="sm" onClick={() => void allow()}>
            {asked ? 'Open System Settings' : 'Continue'}
          </Button>
        </div>
      )}
      {key && status === 'watching' && <p className="px-3.5 pb-3 text-secondary-ink">On. Hold {talkKeyChoices.find((choice) => choice.value === key)?.shortLabel}, talk, and let go to send. It goes to the Bot chosen in Settings › General, or the chat that’s open.</p>}
      {key && status === 'noHelper' && <p className="px-3.5 pb-3 text-danger">Usual Bot’s helper isn’t running, so it can’t hear the key. Quit Usual Bot and open it again.</p>}
    </div>
  )
}

export function updateWords(update: DesktopUpdate | null): string {
  switch (update?.state) {
    case 'off':
      return update.why === 'noFeed' ? 'This build has no address to look for updates at. The rehearsal’s builds do.' : 'Updates work only in a packaged app.'
    case 'checking':
      return 'Looking for an update…'
    case 'downloading':
      return 'Downloading the update…'
    case 'none':
      return 'This is the newest version.'
    case 'ready':
      return `Version ${update.version} is ready.`
    case 'failed':
      return `The update didn’t work: ${update.words}`
    default:
      return 'Not looked yet.'
  }
}

export function UpdateParts({ bridge }: { bridge: DesktopTrials }) {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null)
  useEffect(() => {
    void bridge.update().then(setUpdate)
    return bridge.onUpdate((next) => {
      setUpdate(next)
      announce(updateWords(next))
    })
  }, [bridge])
  const busy = update?.state === 'checking' || update?.state === 'downloading'
  return (
    <div className={`${box} flex flex-wrap items-center gap-2 px-3.5 py-2.5`}>
      <p className="min-w-0 flex-1">{updateWords(update)}</p>
      {update?.state === 'ready' ? (
        <Button size="sm" onClick={() => bridge.installUpdate()}>
          Restart to Update
        </Button>
      ) : (
        <Button size="sm" variant="outline" disabled={busy || update === null || update.state === 'off'} onClick={() => bridge.checkForUpdate()}>
          Check for Updates
        </Button>
      )}
    </div>
  )
}

export function MoveParts() {
  const [words, setWords] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const rehearse = async () => {
    setBusy(true)
    const done = await rehearseMove()
    setWords(done)
    announce(done.join('. '))
    setBusy(false)
  }
  return (
    <div className={`${box} flex flex-col items-start gap-2 px-3.5 py-2.5`}>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void rehearse()}>
        Rehearse
      </Button>
      {words.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}
