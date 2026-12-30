/**
 * Settings › General's Mac parts, in the Mac app only. Opening at login and the menu bar item, updates,
 * and the key that opens Quick Message in any app, which you record by pressing it.
 */
import type { DesktopChoices, DesktopExtras, DesktopQuickKey, DesktopQuickKeyChange } from '@shared/desktopMac'
import { useCallback, useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { versionText } from '@/features/settings/About'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection, SettingsToggle, SettingsValue } from '@/features/settings/parts'
import { betaWords } from '@/features/settings/betaWords'
import { shortcutFrom } from '@/features/settings/shortcutRecorder'
import { desktopMac } from '@/lib/desktop'
import { macUpdate } from '@/lib/macUpdate'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'

/** The choices the Mac app keeps itself, read once and after each change. `null` outside it. */
export function useDesktopChoices(): [DesktopChoices | null, (change: Partial<DesktopChoices>) => void] {
  const [choices, setChoices] = useState<DesktopChoices | null>(null)
  useEffect(() => void desktopMac?.choices?.().then(setChoices), [])
  const choose = useCallback((change: Partial<DesktopChoices>) => {
    setChoices((current) => (current ? { ...current, ...change } : current))
    void desktopMac?.choose?.(change).then(setChoices)
  }, [])
  return [choices, choose]
}

/** Read again when you come back: it can change in System Settings. */
function useLook(look: () => void) {
  useEffect(() => {
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [look])
}

export function ThisMacSection() {
  const [extras, setExtras] = useState<DesktopExtras | null>(null)
  const [choices, choose] = useDesktopChoices()
  useLook(useCallback(() => void desktopMac?.extras().then(setExtras), []))
  if (!extras) return null
  return (
    <SettingsSection
      title="This Mac"
      footer={choices?.menuBar === false ? 'With its window closed, Usual Bot opens again from the Dock.' : 'Usual Bot stays in the menu bar after you close its window.'}
    >
      <SettingsToggle
        label="Open at login"
        checked={extras.opensAtLogin || extras.loginNeedsApproval}
        disabled={!extras.packaged}
        onChange={(on) => void desktopMac?.setOpensAtLogin(on).then(setExtras)}
      />
      {extras.loginNeedsApproval && (
        <SettingsActions>
          <Button type="button" size="sm" variant="outline" onClick={() => desktopMac?.showLoginItems?.()}>
            Approve in Login Items
          </Button>
        </SettingsActions>
      )}
      {choices && <SettingsToggle label="Show in menu bar" note="Quick Message, your Bots and what they’re doing." checked={choices.menuBar} onChange={(menuBar) => choose({ menuBar })} />}
    </SettingsSection>
  )
}

function updateLine(update: typeof macUpdate): string {
  const state = update.state
  switch (state?.state) {
    case 'off':
      return 'Only the app from GitHub Releases updates.'
    case 'checking':
      return 'Looking for an update…'
    case 'downloading':
      return `Downloading ${state.version}…`
    case 'failed':
      return state.words
    case 'ready':
      return state.isBack ? `${state.version} is ready to go back to.` : `${state.version} is ready.`
    default:
      return 'Up to date.'
  }
}

export function UpdatesSection() {
  const app = useApp()
  const update = useModel(macUpdate)
  const [choices, choose] = useDesktopChoices()
  if (!desktopMac) return null
  const isOff = update.state?.state === 'off'
  return (
    <SettingsSection
      title="Updates"
      footer={choices?.autoUpdate === false || isOff ? 'An update goes in when you quit Usual Bot, or when you choose Restart to Update.' : 'An update goes in by itself while you’re away from this Mac and no call is on, or when you quit.'}
    >
      <SettingsValue label={`Version ${versionText(app.info.build)}`}>
        <span className={update.state?.state === 'failed' ? 'text-danger' : undefined}>{updateLine(update)}</span>
      </SettingsValue>
      {choices && <SettingsToggle label="Update automatically" checked={choices.autoUpdate && !isOff} disabled={isOff} onChange={(autoUpdate) => choose({ autoUpdate })} />}
      {choices?.betas !== undefined && <SettingsToggle label={betaWords.label} note={betaWords.detail} checked={choices.betas && !isOff} disabled={isOff} onChange={(betas) => choose({ betas })} />}
      {update.ready && (
        <SettingsActions>
          <Button type="button" size="sm" variant="outline" onClick={update.restart}>
            Restart to Update
          </Button>
        </SettingsActions>
      )}
    </SettingsSection>
  )
}

export function QuickMessageSection() {
  const quickKey = desktopMac?.quickKey
  const [state, setState] = useState<DesktopQuickKey | null>(null)
  /** Said here before the app is asked: a press that can't be a shortcut. */
  const [problem, setProblem] = useState<string | null>(null)
  useLook(useCallback(() => void quickKey?.read().then(setState), [quickKey]))
  if (!quickKey || !state) return null
  const change = (to: DesktopQuickKeyChange) => {
    setProblem(null)
    void quickKey.change(to).then((next) => {
      setState(next)
      if (next?.problem) announce(next.problem)
    })
  }
  const words = problem ?? state.problem
  return (
    <SettingsSection title="Quick Message" footer="Click it, then press new keys with ⌃, ⌥ or ⌘. ⌥Space is the default.">
      <SettingsRow label="Keyboard shortcut">
        <ShortcutRecorder
          label={state.label}
          change={change}
          refuse={(why) => {
            setProblem(why)
            announce(why)
          }}
        />
      </SettingsRow>
      <SettingsActions>
        <Button type="button" size="sm" variant="outline" onClick={() => change({ to: 'default' })}>
          Restore Default
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!state.isOn} onClick={() => change({ to: 'off' })}>
          Disable Shortcut
        </Button>
      </SettingsActions>
      {words ? <SettingsNote tone="danger">{words}</SettingsNote> : !state.isOn && <SettingsNote>Shortcut off. Quick Message is still in the menu bar.</SettingsNote>}
    </SettingsSection>
  )
}

interface KeyboardLayout {
  getLayoutMap?: () => Promise<{ get(code: string): string | undefined }>
}

/** Click, then press the keys. Esc, a click elsewhere or another window ends it as it was. */
function ShortcutRecorder({ label, change, refuse }: { label: string | null; change: (to: DesktopQuickKeyChange) => void; refuse: (why: string) => void }) {
  const [recording, setRecording] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const parts = useRef({ change, refuse })
  useEffect(() => {
    parts.current = { change, refuse }
  })
  useEffect(() => {
    if (!recording) return
    let isOver = false
    let layout: { get(code: string): string | undefined } | null = null
    void (navigator as Navigator & { keyboard?: KeyboardLayout }).keyboard?.getLayoutMap?.().then(
      (map) => (layout = map),
      () => undefined
    )
    const end = (to: DesktopQuickKeyChange = { to: 'keep' }) => {
      if (isOver) return
      isOver = true
      setRecording(false)
      parts.current.change(to)
    }
    const press = (event: KeyboardEvent) => {
      // Every key is the recorder's: not the page's, a menu's, or the sheet's Esc.
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat) return
      if (event.code === 'Escape') return end()
      const { code, ctrlKey, altKey, shiftKey, metaKey } = event
      const made = shortcutFrom({ code, typed: layout?.get(code), ctrlKey, altKey, shiftKey, metaKey })
      if (made === null) return
      if (typeof made === 'string') return parts.current.refuse(made)
      end(made)
    }
    const away = (event: Event) => {
      if (!(event.target instanceof Node && button.current?.contains(event.target))) end()
    }
    const left = () => end()
    window.addEventListener('keydown', press, true)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('blur', left)
    return () => {
      window.removeEventListener('keydown', press, true)
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('blur', left)
      if (!isOver) parts.current.change({ to: 'keep' })
      isOver = true
    }
  }, [recording])
  return (
    <Button
      ref={button}
      type="button"
      size="sm"
      variant="outline"
      aria-label={`Quick Message keyboard shortcut: ${recording ? 'press shortcut' : (label ?? 'none')}`}
      aria-description="Activate, then press a shortcut. Escape cancels."
      className={cn('min-w-[180px] rounded-full', recording && 'border-ring text-secondary-ink')}
      onClick={() => {
        if (!recording) change({ to: 'recording' })
        setRecording(!recording)
      }}
    >
      {recording ? 'Press shortcut…' : (label ?? 'Record Shortcut')}
    </Button>
  )
}
