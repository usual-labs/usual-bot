/**
 * What the window holds besides the address (RootView.swift's `@State`): which sheets are up, the
 * terminal drawer, the call, the sidebar's rail. Features reach it with `useShell()`; the shell
 * mounts `ShellProvider` once.
 */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'
import { currentCall } from '@/features/voice/currentCall'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export interface ShellUI {
  /** The page is laid out as the iPhone app (narrower than 700 px). */
  isPhone: boolean
  /** The sidebar is the narrow rail of avatars. */
  isRail: boolean
  /** Collapse or Expand Sidebar (⌃⌘S). */
  toggleSidebar(): void
  palette: boolean
  setPalette(open: boolean): void
  shortcutsSheet: boolean
  setShortcutsSheet(open: boolean): void
  /** New Bot… and New Room…: their sheets, which open the new chat when made. */
  newBot(): void
  newRoom(): void
  /** The terminal drawer under a Bot's chat (⌃`): open for every Bot's chat until you hide it, as on the Mac. */
  terminalShown: boolean
  setTerminalShown(shown: boolean): void
  /** The Bot a voice call is with, while one runs. */
  calling: string | null
  startCall(contactId: string): void
  endCall(): void
  /** Shows a sheet of a feature's own over the page; `render` gets a way to close it. */
  showDialog(render: (close: () => void) => ReactNode): void
}

const ShellContext = createContext<ShellUI | null>(null)

export function useShell(): ShellUI {
  const shell = useContext(ShellContext)
  if (!shell) throw new Error('useShell needs the shell above it.')
  return shell
}

/** The dialogs features opened with `showDialog`, for the shell to draw. */
export interface ShownDialog {
  id: number
  render: (close: () => void) => ReactNode
}

export interface ShellState {
  ui: ShellUI
  newBotOpen: boolean
  setNewBotOpen(open: boolean): void
  newRoomOpen: boolean
  setNewRoomOpen(open: boolean): void
  dialogs: ShownDialog[]
  closeDialog(id: number): void
}

const terminalKey = 'showsTerminal'
let nextDialog = 1

/** The shell's state; `ShellProvider` hands `ui` to features. */
export function useShellState(options: { gateway: GatewayModel; isPhone: boolean; isRail: boolean; toggleSidebar: () => void }): ShellState {
  const { gateway, isPhone, isRail, toggleSidebar } = options
  const [palette, setPalette] = useState(false)
  const [shortcutsSheet, setShortcutsSheet] = useState(false)
  const [newBotOpen, setNewBotOpen] = useState(false)
  const [newRoomOpen, setNewRoomOpen] = useState(false)
  const [terminalShown, setTerminal] = useState(() => local.get(terminalKey) === '1')
  const calling = useModel(currentCall).contactId
  const [dialogs, setDialogs] = useState<ShownDialog[]>([])

  const setTerminalShown = useCallback((shown: boolean) => {
    local.set(terminalKey, shown ? '1' : null)
    setTerminal(shown)
  }, [])
  const closeDialog = useCallback((id: number) => setDialogs((list) => list.filter((dialog) => dialog.id !== id)), [])

  const ui = useMemo<ShellUI>(
    () => ({
      isPhone,
      isRail,
      toggleSidebar,
      palette,
      setPalette,
      shortcutsSheet,
      setShortcutsSheet,
      // One sheet at a time: the palette closes as a sheet opens.
      newBot: () => {
        setPalette(false)
        setNewBotOpen(true)
      },
      newRoom: () => {
        setPalette(false)
        setNewRoomOpen(true)
      },
      terminalShown,
      setTerminalShown,
      calling,
      startCall: (contactId) => currentCall.start(gateway, contactId),
      endCall: () => currentCall.end(),
      showDialog: (render) => {
        const id = nextDialog++
        setPalette(false)
        setDialogs((list) => [...list, { id, render }])
      }
    }),
    [gateway, isPhone, isRail, toggleSidebar, palette, shortcutsSheet, terminalShown, setTerminalShown, calling]
  )
  return { ui, newBotOpen, setNewBotOpen, newRoomOpen, setNewRoomOpen, dialogs, closeDialog }
}

export function ShellProvider({ value, children }: { value: ShellUI; children: ReactNode }) {
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}
