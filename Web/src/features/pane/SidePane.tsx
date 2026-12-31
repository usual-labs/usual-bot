/**
 * The pane on the right of a chat, with tabs: the Bot's Space, its profile, files, its browser and computer,
 * shells and the commands it ran; a room has its Space, its details and files. Each chat has its own
 * (`Panes`). It's as wide as you left it, and in the smallest windows it covers the chat.
 *
 * Mounted beside every chat, open or not, as it has the pane's keys.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { MenuEntry } from '@/components/menu'
import { pin } from '@/features/artifacts/artifactActions'
import { pinEntry } from '@/features/artifacts/artifactMenu'
import { PaneStrip, type PaneStripProps, tabIds } from '@/features/pane/PaneStrip'
import { paneWidth } from '@/features/pane/paneWidth'
import { TabContent } from '@/features/pane/TabContent'
import { tabIcon, tabTitle } from '@/features/pane/tabWords'
import { useInUse } from '@/features/pane/useInUse'
import { useTabNames } from '@/features/pane/useTabNames'
import { useWorkingTabs } from '@/features/pane/useWorkingTabs'
import { useMenuWords } from '@/features/shell/menuBar'
import { tabPath, useShellNavigation } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { ShortcutsHere, useShortcut } from '@/features/shell/useShortcuts'
import { startSideChat } from '@/features/sideChats/startSideChat'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { useTerminalButton } from '@/features/terminal/terminalButton'
import { cn } from '@/lib/utils'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { allTabs, chosenTab, newTerminal, type Pane, type PaneTab, tabKey } from '@/model/pane/tabs'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'

/** `width` is `null` when the pane covers the chat. */
export function SidePane({ gateway, contact, width }: { gateway: GatewayModel; contact: Contact; width: number | null }) {
  const panes = useModel(panesOf(gateway))
  const pane = panes.of(contact.id)
  const frame = useRef<HTMLElement>(null)
  const [adding, setAdding] = useState(false)
  const { inUse, mine } = useInUse(frame, pane.isOpen)
  const closed = useRef({ byMenu: false, at: -Infinity })
  // For a tab its Bot opens meanwhile (`openedTabs.ts`).
  useEffect(() => {
    panes.isInUse = inUse
    return () => void (panes.isInUse = false)
  }, [panes, inUse])

  const hide = () => {
    const had = frame.current?.contains(document.activeElement)
    panes.setOpen(contact.id, false)
    if (had) document.querySelector<HTMLElement>('[data-typing-target]')?.focus()
  }
  /** Space can't be closed, so closing it puts the pane away. */
  const close = (key: string) => {
    if (key === 'space') return hide()
    panes.close(contact.id, key)
    // The keys stay in the pane: on the tab that took its place.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) frame.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()
    })
  }

  useShortcut('togglePane', () => (pane.isOpen ? hide() : panes.setOpen(contact.id, true)))
  useShortcut('newTab', () => {
    panes.setOpen(contact.id, true)
    setAdding(true)
  })
  useShortcut(
    'closeTab',
    (event) => {
      // The menu bar has this key too (Desktop/src/menu.ts), for when a PDF has the keyboard: one press closes one tab, whichever hears it first.
      const [byMenu, at] = [event.key === '', performance.now()]
      if (byMenu !== closed.current.byMenu && at - closed.current.at < 150) return
      closed.current = { byMenu, at }
      close(tabKey(chosenTab(pane)))
    },
    pane.isOpen && inUse
  )
  useShortcut('previousTab', () => panes.step(contact.id, -1), pane.isOpen && pane.tabs.length > 0)
  useShortcut('nextTab', () => panes.step(contact.id, 1), pane.isOpen && pane.tabs.length > 0)
  useMenuWords('togglePane', { label: pane.isOpen ? 'Hide Side Pane' : 'Show Side Pane' })

  if (!pane.isOpen) return null
  return (
    <aside
      ref={frame}
      aria-label="Side Pane"
      data-typing-area=""
      {...mine}
      className={cn('panel-slide-in flex h-full flex-col bg-pane', width === null ? 'absolute inset-0 z-30' : 'relative shrink-0 border-l border-border')}
      style={width === null ? undefined : { width }}
    >
      <Strip
        gateway={gateway}
        contact={contact}
        pane={pane}
        choose={(tab) => panes.open(contact.id, tab)}
        close={close}
        move={(key, place) => panes.move(contact.id, key, place)}
        openInWindow={(key) => {
          const tab = panes.take(contact.id, key)
          if (tab) openInOwnWindow(tabPath(gateway.id, contact.id, tab))
        }}
        adding={adding}
        setAdding={setAdding}
        onHide={width === null ? hide : null}
      />
      <ShortcutsHere.Provider value={inUse}>
        <Contents key={contact.id} gateway={gateway} contact={contact} pane={pane} />
      </ShortcutsHere.Provider>
      {width !== null && <Edge width={width} />}
    </aside>
  )
}

/** The tabs, with what follows the chat word by word: the rest of the pane needn't be drawn again for it. */
function Strip({ gateway, ...props }: Omit<PaneStripProps, 'working' | 'additions' | 'names' | 'isPinned' | 'extras' | 'closeOthers'> & { gateway: GatewayModel }) {
  const { contact, pane } = props
  const working = useWorkingTabs(contact)
  const additions = useAdditions(gateway, contact)
  const names = useTabNames(gateway, contact, pane.tabs)
  // A room member's isn't pinned here: Pin is for its Bot's own Space.
  const own = (tab: PaneTab) => (tab.kind === 'artifact' && tab.profile === undefined ? names.artifact(tab) : null)
  const isPinned = (tab: PaneTab) => own(tab)?.isPinned === true
  const extras = (tab: PaneTab): MenuEntry[] => {
    const artifact = own(tab)
    return artifact ? [pinEntry(artifact, () => pin(gateway, contact, artifactsOf(gateway).of(profileOf(contact)), artifact))] : []
  }
  return <PaneStrip {...props} working={working} additions={additions} names={names} isPinned={isPinned} extras={extras} closeOthers={(key) => panesOf(gateway).closeOthers(contact.id, key, isPinned)} />
}

/** What stays behind the tab in view once you've looked at it: going back finds it where you left it, with nothing to read again. */
const keeps: readonly PaneTab['kind'][] = ['space', 'file', 'roomFile', 'artifact', 'widget']

/** The tab in view. */
const Contents = memo(function Contents({ gateway, contact, pane }: { gateway: GatewayModel; contact: Contact; pane: Pane }) {
  const app = useApp()
  const chosen = tabKey(chosenTab(pane))
  // Its picture closing hands control back, and a look at another tab in the middle of a sign-in mustn't.
  const screen = useModel(useMemo(() => (contact.kind === 'agent' && gateway.contact(contact.id) ? mediaHub(app).screen(gateway, contact) : null), [app, gateway, contact]))
  const stays = (tab: PaneTab) => keeps.includes(tab.kind) || (tab.kind === 'computer' && screen?.control === 'you')
  const [seen, setSeen] = useState<string[]>([chosen])
  if (!seen.includes(chosen)) setSeen([...seen, chosen])
  return (
    <div className="relative min-h-0 flex-1">
      {allTabs(pane).map((tab) => {
        const key = tabKey(tab)
        const isChosen = key === chosen
        if (!isChosen && !(stays(tab) && seen.includes(key))) return null
        const ids = tabIds(key)
        return (
          <div key={key} role="tabpanel" id={ids.content} aria-labelledby={ids.tab} hidden={!isChosen} className="absolute inset-0">
            <TabContent gateway={gateway} contact={contact} tab={tab} />
          </div>
        )
      })}
    </div>
  )
})

/** What + offers: another side chat or shell, and what there's one of. */
function useAdditions(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  const navigation = useShellNavigation()
  const screens = useScreenButtons(gateway.id, contact.id)
  const terminal = useTerminalButton(gateway.id, contact.id)
  const entry = (tab: PaneTab, label = tabTitle(tab, contact), onSelect = () => navigation.openTab(tab)): MenuEntry => ({ kind: 'item', label, icon: tabIcon(tab, contact), onSelect })
  const profile = entry({ kind: 'profile', page: '' })
  if (contact.kind === 'room') return [profile]
  return [
    entry({ kind: 'sideChat', id: '' }, 'Side Chat', () => startSideChat(gateway, contact)),
    entry({ kind: 'browser' }, 'Browser', screens.browser.press),
    entry({ kind: 'computer' }, 'Computer', screens.computer.press),
    ...(terminal ? [entry({ kind: 'terminal', id: '' }, 'Terminal', () => navigation.openTab(newTerminal()))] : []),
    entry({ kind: 'commands' }, `Commands ${contact.name} Ran`),
    profile
  ]
}

/** The line between the chat and the pane, and a strip over it to drag. */
function Edge({ width }: { width: number }) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const end = () => {
    if (start.current) paneWidth.keep()
    start.current = null
  }
  useEffect(() => end, [])
  return (
    <div
      aria-hidden="true"
      className="absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-col-resize touch-none"
      data-no-drag=""
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, width }
      }}
      onPointerMove={(event) => {
        if (start.current) paneWidth.set(start.current.width - (event.clientX - start.current.x))
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}
