/**
 * Port of UsualUI/Terminal/TerminalDrawer.swift and TerminalShellView.swift.
 *
 * The terminal drawer along the bottom of a chat: the Bot's shell, and the commands it ran. Its
 * height and tab are kept for every Bot. xterm.js draws the shell (the Mac draws its own
 * `TerminalScreen`); the shell is told the drawer's size in characters, so it wraps where the
 * drawer does. Click it and type: keys go to the shell as a terminal sends them, and pasting
 * goes in as the shell asked.
 */
import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Copy, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { shortcutLabels, shortcuts } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { BotCommandsView } from '@/features/terminal/BotCommandsView'
import { local } from '@/lib/storage'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import { useApp, useGateway, useThread } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { describePlace, type BotTerminal as TerminalModel } from '@/model/terminal/botTerminal'
import { callThreadFor } from '@/model/voice/callThread'

type Tab = 'shell' | 'commands'
const keys = { height: 'terminalHeight', tab: 'terminalTab' }
const heightRange = [120, 700] as const

export function BotTerminal(props: { gatewayId: string; contactId: string; onClose: () => void }) {
  const { gatewayId, contactId, onClose } = props
  const app = useApp()
  const gateway = useGateway(gatewayId)
  const contact = gateway?.contact(contactId) ?? null
  // The hub keeps one shell per Bot, so a new contact object for the same Bot gives the same shell.
  const terminal = useModel(useMemo(() => (gateway && contact ? mediaHub(app).terminal(gateway, contact) : null), [app, gateway, contact]))
  const thread = useThread(contactId)
  const [tab, setTab] = useState<Tab>(() => (local.get(keys.tab) === 'commands' ? 'commands' : 'shell'))
  const [height, setHeight] = useState(() => clamp(Number(local.get(keys.height)) || 260))
  const isOnline = gateway?.linkState.isOnline ?? false
  const available = terminal?.availability.kind === 'available'

  useShortcut('terminal', () => onClose())

  useEffect(() => {
    if (isOnline) void terminal?.refresh()
  }, [terminal, isOnline])

  // Opens the shell when its tab shows and it can.
  useEffect(() => {
    if (tab !== 'shell' || !isOnline || !available || !terminal) return
    if (terminal.connection.kind === 'idle') terminal.start()
  }, [tab, isOnline, available, terminal])

  const choose = (next: Tab) => {
    setTab(next)
    local.set(keys.tab, next)
  }

  if (!gateway || !contact || !terminal) return null
  const items = thread ? callThreadFor(thread).items : []
  const hideKey = shortcutLabels(shortcuts.terminal)[0]

  return (
    <section aria-label={`${contact.name}’s terminal`} className="relative flex flex-col bg-terminal-background text-terminal-ink" style={{ height }} data-slot="bot-terminal">
      <Grip height={height} onResize={(next) => setHeight(next)} onDone={(next) => local.set(keys.height, String(next))} />
      <header className="flex items-center gap-1.5 bg-terminal-bar px-2.5 pt-2 pb-1.5 text-[11px]">
        <div role="tablist" aria-label="Terminal" className="flex shrink-0 items-center gap-1.5">
          <TabButton selected={tab === 'shell'} onClick={() => choose('shell')}>
            Shell
          </TabButton>
          <TabButton selected={tab === 'commands'} onClick={() => choose('commands')}>
            {contact.name}’s Commands
          </TabButton>
        </div>
        {tab === 'shell' && terminal.place && (
          <span className="min-w-0 truncate pl-1.5 font-mono text-terminal-secondary-ink [direction:rtl]" title={describePlace(terminal.place)}>
            <bdi>{describePlace(terminal.place)}</bdi>
          </span>
        )}
        <span className="flex-1" />
        {tab === 'shell' && terminal.text && (
          <BarButton
            label="Copy All"
            onClick={() => {
              void navigator.clipboard.writeText(stripEscapes(terminal.text)).then(
                () => toast('Copied the shell’s output'),
                () => toast.error('The browser didn’t allow copying. Select the text and copy it instead.')
              )
            }}
          >
            <Copy className="size-3" aria-hidden="true" />
          </BarButton>
        )}
        <BarButton label="Hide Terminal" onClick={onClose}>
          <span>Hide</span>
          {hideKey && <kbd className="rounded-[3px] border border-terminal-divider px-1 font-sans text-[10px]">{hideKey}</kbd>}
        </BarButton>
      </header>
      <div className="h-px bg-terminal-divider" />
      <div className="relative min-h-0 flex-1" role="tabpanel">
        {tab === 'commands' ? <BotCommandsView botName={contact.name} items={items} /> : <Shell terminal={terminal} botName={contact.name} isOnline={isOnline} />}
      </div>
    </section>
  )
}

function Shell({ terminal, botName, isOnline }: { terminal: TerminalModel; botName: string; isOnline: boolean }) {
  const { availability, connection } = terminal
  if (!isOnline && connection.kind !== 'live') return <Note text="You’re offline. The shell opens when the gateway is back." />
  switch (availability.kind) {
    case 'unknown':
      return <Spinner />
    case 'noPlugin':
      return <Note text="Your gateway’s usual-bot plugin has no shell yet." detail="Update it from Plugins, the puzzle piece in the sidebar, then restart the gateway." />
    case 'sandboxed':
      return <Note text={`${botName} runs its commands in ${availability.backend}, not on the gateway’s computer, so there’s no shell to open here.`} detail={`${botName}’s Commands shows what it ran.`} />
  }
  switch (connection.kind) {
    case 'idle':
    case 'connecting':
      return <Spinner />
    case 'live':
      return <ShellScreen terminal={terminal} />
    case 'ended':
      return (
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1">
            <ShellScreen terminal={terminal} />
          </div>
          <div className="flex items-center gap-2 bg-terminal-bar px-2.5 py-1.5 text-[11px]">
            <span className="flex-1 text-terminal-secondary-ink" role="status">
              {connection.code === null ? 'The shell ended.' : `The shell ended (exit ${connection.code}).`}
            </span>
            <RestartButton terminal={terminal} title="New Shell" />
          </div>
        </div>
      )
    case 'failed':
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-[12px]">
          <p role="alert">{connection.message}</p>
          <RestartButton terminal={terminal} title="Try Again" />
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

/** The shell's screen: xterm.js, fed what the Bot's shell printed, sized to the drawer. */
function ShellScreen({ terminal }: { terminal: TerminalModel }) {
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
    screen.focus()
    return () => {
      observer.disconnect()
      typed.dispose()
      detach()
      screen.dispose()
    }
  }, [terminal])
  return <div ref={host} className="h-full w-full overflow-hidden p-2.5 font-mono" aria-label="Shell" />
}

function RestartButton({ terminal, title }: { terminal: TerminalModel; title: string }) {
  return (
    <button type="button" onClick={() => terminal.start()} className="cursor-pointer rounded-md border border-terminal-divider px-2.5 py-1 text-[12px] text-terminal-ink outline-none hover:bg-terminal-selected-tab focus-visible:ring-[3px] focus-visible:ring-ring/50">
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

function TabButton({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={cn(
        'shrink-0 cursor-pointer truncate rounded-md px-[9px] py-[3px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        selected ? 'bg-terminal-selected-tab text-terminal-ink' : 'text-terminal-secondary-ink hover:text-terminal-ink'
      )}
    >
      {children}
    </button>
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

/** The drawer's top edge: drag it to resize, or focus it and use the arrow keys. */
function Grip({ height, onResize, onDone }: { height: number; onResize: (height: number) => void; onDone: (height: number) => void }) {
  const start = useRef<{ y: number; height: number } | null>(null)
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Terminal height"
      aria-valuemin={heightRange[0]}
      aria-valuemax={heightRange[1]}
      aria-valuenow={Math.round(height)}
      tabIndex={0}
      className="group absolute inset-x-0 -top-1 z-10 flex h-2 cursor-ns-resize touch-none justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { y: event.clientY, height }
      }}
      onPointerMove={(event) => {
        if (start.current) onResize(clamp(start.current.height - (event.clientY - start.current.y)))
      }}
      onPointerUp={() => {
        start.current = null
        onDone(height)
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 60 : 20
        const next = event.key === 'ArrowUp' ? clamp(height + step) : event.key === 'ArrowDown' ? clamp(height - step) : null
        if (next === null) return
        event.preventDefault()
        onResize(next)
        onDone(next)
      }}
    >
      <span className="mt-[3px] h-[3px] w-9 rounded-full bg-terminal-divider group-hover:bg-terminal-secondary-ink" aria-hidden="true" />
    </div>
  )
}

function clamp(height: number): number {
  return Math.min(Math.max(height, heightRange[0]), heightRange[1])
}

/** The shell's output without its colours and cursor moves, for the clipboard. */
// eslint-disable-next-line no-control-regex
const escapes = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g

export function stripEscapes(text: string): string {
  return text.replace(escapes, '').replace(/\r\n/g, '\n').replace(/\r/g, '')
}
