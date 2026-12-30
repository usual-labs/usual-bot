/**
 * A Bot's computer, live: who's in control along the top, the screen below, scaled to fit. noVNC
 * draws it on the socket the model opened. While you're in control, the mouse and keyboard go to
 * it: ⌘ acts as Control there, since the Bot's desktop is Linux, but ⌘Q and ⌘W stay here. Watching, nothing you do reaches it. On a phone, tap to click and use the bar's
 * keyboard to type.
 */
import RFB from '@novnc/novnc'
import { Keyboard } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Failed, OverlayButton, Overlay, ScreenBar, Stage, StatusPill, Working, type PillTone } from '@/features/screen/ScreenParts'
import type { Contact } from '@/model/contact'
import { isUsingTool } from '@/model/terminal/botCommands'
import { Keysym, keysymFor } from '@/model/screen/keysym'
import type { BotScreen } from '@/model/screen/botScreen'
import type { CallThread } from '@/model/voice/callThread'

/** Hermes's tool for the Bot's desktop. */
const isComputerTool = (name: string) => name === 'computer_use'

export function ComputerView({ contact, screen, thread, isOnline, onClose }: { contact: Contact; screen: BotScreen; thread: CallThread | null; isOnline: boolean; onClose?: () => void }) {
  const [showsKeyboard, setShowsKeyboard] = useState(false)
  const rfb = useRef<RFB | null>(null)
  const control = screen.control
  const status = screen.status
  const name = contact.name

  useEffect(() => {
    void screen.refresh().then(() => {
      if (screen.status?.running && screen.connection.kind === 'idle') screen.connect()
    })
    return () => screen.disconnect()
  }, [screen])

  // Come back to a live picture once the gateway is. A page opened at the computer's address
  // before its socket was up couldn't read the status: read it now, or it says "Checking" forever.
  useEffect(() => {
    if (!isOnline) return
    if (!screen.status) {
      void screen.refresh().then(() => {
        if (screen.status?.running && screen.connection.kind === 'idle') screen.connect()
      })
    } else if (screen.connection.kind === 'failed') screen.connect()
  }, [isOnline, screen])

  useEffect(() => {
    if (control !== 'you') setShowsKeyboard(false)
  }, [control])

  const pill: [string, PillTone] =
    // Nobody's in control of a computer that's off; the page says how to turn it on.
    status?.running === false
      ? ['Computer off', 'secondary']
      : control === 'you'
        ? ['You’re in control', 'danger']
        : control === 'someoneElse'
          ? ['Someone else is in control', 'needsYou']
          : thread && isUsingTool(thread.items, thread.isRunning, isComputerTool)
            ? [`${name} is using it`, 'online']
            : [`${name} is in control`, 'secondary']

  // What's worth knowing under the bar, most pressing first.
  const lines: string[] = []
  if (!isOnline) lines.push('Offline. The screen may be out of date.')
  if (screen.notice) lines.push(screen.notice)
  if (screen.lease?.holder === 'human' && screen.lease.reason) lines.push(`${name} asked: ${screen.lease.reason}`)
  if (control === 'you') {
    if (thread?.isRunning) lines.push(`${name} waits until you hand it back.`)
    if (screen.isUnencrypted) lines.push('Not encrypted, so others on your network could see what you type.')
  }

  const running = status?.running === true && screen.hasScreen
  return (
    <div className="flex h-full flex-col bg-pane">
      <ScreenBar onClose={onClose} closeLabel="Close Computer" lines={lines} problem={screen.problem}>
        <StatusPill text={pill[0]} tone={pill[1]} />
        <span className="flex-1" />
        {running && control === 'you' && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="wide:hidden"
            aria-label={showsKeyboard ? 'Hide Keyboard' : 'Keyboard'}
            aria-pressed={showsKeyboard}
            onClick={() => setShowsKeyboard((value) => !value)}
          >
            <Keyboard aria-hidden="true" />
          </Button>
        )}
        {running &&
          (control === 'you' ? (
            <Button type="button" variant="outline" size="sm" disabled={screen.isBusy || !isOnline} onClick={() => void screen.handBack()} title={`Gives the computer back to ${name}`}>
              Hand Back
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={screen.isBusy || !isOnline || screen.connection.kind !== 'live'}
              onClick={() => void screen.takeOver()}
              title="Lets you use the computer until you hand it back"
            >
              Take Over
            </Button>
          ))}
      </ScreenBar>
      {status && !screen.hasScreen ? (
        <Message text={status.supported ? `${name}’s computer isn’t set up on the gateway.` : `${name} has no computer to show.`} />
      ) : status && !status.running ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <h3 className="text-[15px] font-semibold text-ink">The computer is off</h3>
          <p className="max-w-sm text-[13px] text-secondary-ink">{status.blocker ?? `Turn it on to watch ${name} and take over when it needs you.`}</p>
          <Button type="button" disabled={screen.isBusy || !!status.blocker || !isOnline} onClick={() => void screen.start()}>
            Turn On
          </Button>
        </div>
      ) : (
        <Stage overlay={<ConnectionOverlay screen={screen} isOnline={isOnline} />}>
          {screen.demoImage ? (
            <img src={screen.demoImage} alt={`${name}’s computer`} className="absolute inset-0 m-auto max-h-full max-w-full object-contain" />
          ) : (
            screen.socket && <Canvas screen={screen} rfb={rfb} name={name} />
          )}
          {control === 'you' && <div className="pointer-events-none absolute inset-0 border-2 border-danger/80" aria-hidden="true" />}
          {showsKeyboard && <PhoneKeyboard rfb={rfb} />}
        </Stage>
      )}
    </div>
  )
}

/** noVNC on the model's socket: a new RFB for each socket, view only unless you're in control. */
function Canvas({ screen, rfb, name }: { screen: BotScreen; rfb: React.RefObject<RFB | null>; name: string }) {
  const host = useRef<HTMLDivElement>(null)
  const socket = screen.socket
  const viewOnly = screen.control !== 'you'
  useEffect(() => {
    const element = host.current
    if (!element || !socket) return
    let client: RFB
    try {
      client = new RFB(element, socket, { shared: true })
    } catch (error) {
      // Thrown on from here it would take the whole page down.
      console.error('[usual-bot] The computer’s screen couldn’t start', error)
      return screen.streamRefused('')
    }
    client.scaleViewport = true
    client.resizeSession = false
    client.background = 'transparent'
    client.viewOnly = true
    client.addEventListener('connect', () => screen.streamStarted())
    client.addEventListener('securityfailure', (event) => screen.streamRefused(String((event as CustomEvent<{ reason?: string }>).detail?.reason ?? '')))
    // ⌘ is Control on the Bot's Linux desktop, so ⌘C copies there.
    const keyboard = client._keyboard
    if (keyboard) {
      const send = keyboard.onkeyevent
      keyboard.onkeyevent = (keysym, code, down, numlock, capslock) => {
        if (code === 'MetaLeft' || code === 'MetaRight') send(Keysym.control, 'ControlLeft', down, numlock, capslock)
        else send(keysym, code, down, numlock, capslock)
      }
    }
    rfb.current = client
    return () => {
      rfb.current = null
      // The model closes the socket; this only lets go of the canvas.
      try {
        client.disconnect()
      } catch {
        // Already gone.
      }
    }
  }, [screen, socket, rfb])
  useEffect(() => {
    if (!rfb.current) return
    rfb.current.viewOnly = viewOnly
    // Taking over, the keys go to it at once, without a click on it first.
    if (!viewOnly) rfb.current.focus({ preventScroll: true })
  }, [viewOnly, rfb, socket])
  // noVNC takes every key it hears. ⌘Q and ⌘W quit and close here instead of reaching the Bot's computer: the
  // page's own listener, on the window, hears them as if from there.
  useEffect(() => {
    const element = host.current
    const keep = (event: KeyboardEvent) => {
      if (!event.metaKey || !['q', 'w'].includes(event.key.toLowerCase())) return
      event.stopPropagation()
      if (!window.dispatchEvent(new KeyboardEvent('keydown', event))) event.preventDefault()
    }
    element?.addEventListener('keydown', keep, true)
    return () => element?.removeEventListener('keydown', keep, true)
  }, [])
  return (
    <div
      ref={host}
      role="img"
      aria-label={viewOnly ? `${name}’s computer` : `${name}’s computer. You’re in control: the mouse and keyboard go to it.`}
      className={screen.connection.kind === 'live' ? 'absolute inset-0' : 'absolute inset-0 opacity-40'}
    />
  )
}

function ConnectionOverlay({ screen, isOnline }: { screen: BotScreen; isOnline: boolean }) {
  switch (screen.connection.kind) {
    case 'connecting':
      return <Working text="Connecting to the computer…" />
    case 'failed':
      return <Failed message={screen.connection.message} onRetry={() => screen.connect()} disabled={!isOnline} />
    case 'idle':
      if (!screen.status) return <Working text="Checking the computer…" />
      return (
        <Overlay round>
          <OverlayButton onClick={() => screen.connect()} disabled={!isOnline}>
            Watch
          </OverlayButton>
        </Overlay>
      )
    case 'live':
      return null
  }
}

/** The phone's keyboard for the Bot's screen: what you type goes to it key by key. */
function PhoneKeyboard({ rfb }: { rfb: React.RefObject<RFB | null> }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const press = (keysym: number) => {
    rfb.current?.sendKey(keysym, null, true)
    rfb.current?.sendKey(keysym, null, false)
  }
  return (
    <input
      ref={input}
      aria-label="Type on the computer"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      className="absolute bottom-2 left-1/2 w-48 -translate-x-1/2 rounded-full border border-terminal-divider bg-terminal-bar px-3 py-1.5 text-[13px] text-terminal-ink outline-none"
      placeholder="Type here"
      onKeyDown={(event) => {
        const named: Record<string, number> = { Backspace: Keysym.backspace, Enter: Keysym.returnKey, Tab: Keysym.tab, Escape: Keysym.escape }
        const keysym = named[event.key]
        if (keysym === undefined) return
        event.preventDefault()
        press(keysym)
      }}
      onChange={(event) => {
        for (const character of event.target.value) {
          const keysym = keysymFor(character)
          if (keysym !== null) press(keysym)
        }
        event.target.value = ''
      }}
    />
  )
}

function Message({ text }: { text: string }) {
  return <p className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-secondary-ink">{text}</p>
}
