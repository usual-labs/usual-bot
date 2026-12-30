/**
 * The side pane's two terminal tabs: a shell of yours on the Bot's computer, and the commands the Bot ran.
 * xterm.js draws the shell, which is told its size in characters, so it wraps where the tab does. Click it
 * and type: keys go to the shell as a terminal sends them, and pasting goes in as the shell asked.
 */
import { takeKeyboard } from '@/components/takeKeyboard'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Copy, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { BotCommandsView } from '@/features/terminal/BotCommandsView'
import { useBotShell } from '@/features/terminal/useBotShell'
import { isOwnWindow } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { useThread } from '@/model/react'
import { describePlace, type ShellModel } from '@/model/terminal/botTerminal'
import { callThreadFor } from '@/model/voice/callThread'

export function CommandsTab({ contact }: { contact: Contact }) {
  const thread = useThread(contact.id)
  return (
    <section aria-label={`Commands ${contact.name} ran`} className="h-full bg-terminal-background text-terminal-ink">
      <BotCommandsView botName={contact.name} items={thread ? callThreadFor(thread).items : []} />
    </section>
  )
}

export function ShellTab({ gateway, contact, id }: { gateway: GatewayModel; contact: Contact; id: string }) {
  const terminal = useModel(useBotShell(gateway, contact, id))
  const { isOnline } = useModel(gateway).linkState
  const available = terminal?.availability.kind === 'available'
  const isIdle = terminal?.connection.kind === 'idle'
  // It has the keyboard when you just asked for it, and leaves it alone as you go from chat to chat.
  const wantsKeys = useRef(isOwnWindow())
  const takesKeys = () => {
    const wanted = panesOf(gateway).takeAsked(contact.id, `terminal:${id}`) || wantsKeys.current
    wantsKeys.current = false
    return wanted
  }
  const start = () => {
    wantsKeys.current = true
    terminal?.start()
  }

  useEffect(() => {
    if (isOnline) void terminal?.refresh()
  }, [terminal, isOnline])

  // Opens the shell when its tab shows and it can.
  useEffect(() => {
    if (isOnline && available && isIdle) terminal?.start()
  }, [isOnline, available, isIdle, terminal])

  return (
    <section aria-label={`${contact.name}’s terminal`} className="flex h-full flex-col bg-terminal-background text-terminal-ink" data-slot="bot-terminal">
      <header className="flex min-h-8 shrink-0 items-center gap-1.5 border-b border-terminal-divider bg-terminal-bar px-2.5 text-[11px]">
        {terminal?.place && (
          <span className="min-w-0 truncate font-mono text-terminal-secondary-ink [direction:rtl]" title={describePlace(terminal.place)}>
            <bdi>{describePlace(terminal.place)}</bdi>
          </span>
        )}
        <span className="flex-1" />
        {terminal?.text && (
          <BarButton
            label="Copy All"
            onClick={() => {
              void navigator.clipboard.writeText(stripEscapes(terminal.text)).then(
                () => toast('Copied the shell’s output'),
                () => toast.error('Couldn’t copy it. Select the text and copy it instead.')
              )
            }}
          >
            <Copy className="size-3" aria-hidden="true" />
          </BarButton>
        )}
      </header>
      <div className="relative min-h-0 flex-1">{terminal ? <Shell terminal={terminal} botName={contact.name} isOnline={isOnline} takesKeys={takesKeys} start={start} /> : <Spinner />}</div>
    </section>
  )
}

function Shell({ terminal, botName, isOnline, takesKeys, start }: { terminal: ShellModel; botName: string; isOnline: boolean; takesKeys: () => boolean; start: () => void }) {
  const { availability, connection } = terminal
  if (!isOnline && connection.kind !== 'live') return <Note text="Offline. The shell opens when the gateway is back." />
  switch (availability.kind) {
    case 'unknown':
      return <Spinner />
    case 'noPlugin':
      return <Note text="The usual-bot plugin needs an update for a shell." detail="Update it in Plugins, the puzzle piece in the sidebar, then restart the gateway." />
    case 'sandboxed':
      return <Note text={`${botName} runs commands in ${availability.backend}, so there’s no shell here.`} detail={`Commands ${botName} Ran, in +, shows what it ran.`} />
  }
  switch (connection.kind) {
    case 'idle':
    case 'connecting':
      return <Spinner />
    case 'live':
      return <ShellScreen terminal={terminal} takesKeys={takesKeys} />
    case 'ended':
      return (
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1">
            <ShellScreen terminal={terminal} takesKeys={takesKeys} />
          </div>
          <div className="flex items-center gap-2 bg-terminal-bar px-2.5 py-1.5 text-[11px]">
            <span className="flex-1 text-terminal-secondary-ink" role="status">
              {connection.code === null ? 'The shell ended.' : `The shell ended (exit ${connection.code}).`}
            </span>
            <RestartButton onClick={start} title="New Shell" />
          </div>
        </div>
      )
    case 'failed':
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-[12px]">
          <p role="alert">{connection.message}</p>
          <RestartButton onClick={start} title="Try Again" />
        </div>
      )
  }
}

/** The colours xterm.js draws with, from the page's terminal tokens. */
function terminalTheme(): ITheme {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string) => style.getPropertyValue(name).trim() || undefined
  const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const
  const theme: ITheme = {
    background: read('--terminal-background'),
    foreground: read('--terminal-ink'),
    cursor: read('--terminal-ink'),
    cursorAccent: read('--terminal-background'),
    selectionBackground: read('--terminal-selected-tab')
  }
  const colours = theme as Record<string, string | undefined>
  names.forEach((name, index) => {
    colours[name] = read(`--terminal-ansi-${index}`)
    colours[`bright${name[0]!.toUpperCase()}${name.slice(1)}`] = read(`--terminal-ansi-${index + 8}`)
  })
  return theme
}

/** The shell's screen: xterm.js, fed what the shell printed, sized to the tab. */
function ShellScreen({ terminal, takesKeys }: { terminal: ShellModel; takesKeys: () => boolean }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = host.current
    if (!element) return
    const screen = new Terminal({
      theme: terminalTheme(),
      fontFamily: getComputedStyle(element).fontFamily,
      fontSize: 12,
      cursorBlink: true,
      scrollback: 5_000,
      allowProposedApi: false,
      screenReaderMode: false
    })
    const fit = new FitAddon()
    screen.loadAddon(fit)
    screen.open(element)
    const detach = terminal.attach({ output: (bytes) => screen.write(bytes), reset: () => screen.reset() })
    const typed = screen.onData((data) => terminal.send(data))
    const sized = () => {
      try {
        fit.fit()
      } catch {
        // Not laid out yet.
      }
      terminal.resize(Math.max(screen.cols, 20), Math.max(screen.rows, 4))
    }
    const observer = new ResizeObserver(sized)
    observer.observe(element)
    sized()
    if (takesKeys()) takeKeyboard(() => screen.focus())
    return () => {
      observer.disconnect()
      typed.dispose()
      detach()
      screen.dispose()
    }
    // Whether it takes the keyboard is asked once, as it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminal])
  return <div ref={host} className="h-full w-full overflow-hidden p-2.5 font-mono" aria-label="Shell" />
}

function RestartButton({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer rounded-md border border-terminal-divider px-2.5 py-1 text-[12px] text-terminal-ink outline-none hover:bg-terminal-selected-tab focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {title}
    </button>
  )
}

function Note({ text, detail }: { text: string; detail?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center text-[12px]" role="status">
      <p className="text-terminal-ink">{text}</p>
      {detail && <p className="text-terminal-secondary-ink">{detail}</p>}
    </div>
  )
}

function Spinner() {
  return (
    <div className="flex h-full items-center justify-center" role="status" aria-label="Opening the shell">
      <LoaderCircle className="size-4 animate-spin text-terminal-secondary-ink" aria-hidden="true" />
    </div>
  )
}

function BarButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-terminal-secondary-ink outline-none hover:text-terminal-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
    </button>
  )
}

/** The shell's output without its colours and cursor moves, for the clipboard. */
// eslint-disable-next-line no-control-regex
const escapes = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g

export function stripEscapes(text: string): string {
  return text.replace(escapes, '').replace(/\r\n/g, '\n').replace(/\r/g, '')
}
