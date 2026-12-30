/**
 * A call, Find, and what of the Bot's you can watch live: its computer, its browser and its terminal. One
 * list, drawn as buttons at the top of the Bot's profile, as items in the menu of the name over its chat, and
 * the call as the button beside that name.
 */
import { AudioLines, Globe, type LucideIcon, Monitor, Search, SquareTerminal } from 'lucide-react'
import type { MenuEntry } from '@/components/menu'
import { withShortcut } from '@/features/shell/keyboard'
import { useShell } from '@/features/shell/ShellContext'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { useShellNavigation } from '@/features/shell/navigation'
import { useTerminalButton } from '@/features/terminal/terminalButton'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { openAfterMenu } from '@/features/thread/chatMore'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { isOwnWindow, ownWindowKind } from '@/lib/ownWindow'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { useThread } from '@/model/react'

export interface BotAction {
  id: 'call' | 'find' | 'computer' | 'browser' | 'terminal'
  /** Under the button's icon, where one short word fits. */
  title: string
  /** In the menu, and what a screen reader reads. */
  name: string
  icon: LucideIcon
  tip: string
  /** The Bot is using it now, in words: a green dot. */
  working: string | null
  /** What it opens is showing. */
  isOn: boolean
  isEnabled: boolean
  run: () => void
}

/** The menu leaves out what can't be done now (`isEnabled`); the buttons keep their places. */
export function useBotActions(gateway: GatewayModel, contact: Contact): BotAction[] {
  const shell = useShell()
  const navigation = useShellNavigation()
  const panes = useModel(panesOf(gateway))
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const finder = useLoadedFinder(isBot ? contact.id : null)
  const { computer, browser } = useScreenButtons(gateway.id, contact.id)
  const terminal = useTerminalButton(gateway.id, contact.id)
  if (!isBot) return []
  // A profile in a window of its own: the call's box is in the chat's.
  const isAlone = ownWindowKind() === 'tab'
  const still = { working: null, isOn: false, isEnabled: true }
  const actions: BotAction[] = [
    { ...still, id: 'call', title: 'Call', name: 'Voice Call', icon: AudioLines, tip: 'Voice Call', isEnabled: thread?.phase === 'ready' && shell.calling === null && !isAlone, run: () => shell.startCall(contact.id) },
    { ...still, id: 'find', title: 'Find', name: 'Find in Chat', icon: Search, tip: withShortcut('Find in Chat', 'findInChat'), isEnabled: finder !== null, run: () => finder && openAfterMenu(finder) },
    { ...still, id: 'computer', title: 'Computer', name: `${contact.name}’s Computer`, icon: Monitor, tip: 'Computer', working: computer.working ? `${contact.name} is using its computer` : null, run: computer.press },
    { ...still, id: 'browser', title: 'Browser', name: `${contact.name}’s Browser`, icon: Globe, tip: 'Browser', working: browser.working ? `${contact.name} is browsing` : null, run: browser.press }
  ]
  // For those who turned it on.
  if (terminal && !shell.isPhone) {
    const shown = !isOwnWindow() && panes.shows(contact.id, 'terminal')
    actions.push({
      id: 'terminal',
      title: 'Terminal',
      name: shown ? 'Hide Terminal' : 'Show Terminal',
      icon: SquareTerminal,
      tip: withShortcut(shown ? 'Hide Terminal' : 'Show Terminal', 'terminal'),
      working: terminal.working ? `${contact.name} is running a command` : null,
      isOn: shown,
      isEnabled: true,
      run: () => (isOwnWindow() ? navigation.openTab({ kind: 'terminal', id: 'window' }) : panes.toggleTerminal(contact.id))
    })
  }
  return actions
}

export function botActionEntries(actions: BotAction[]): MenuEntry[] {
  return actions.filter((action) => action.isEnabled).map((action) => ({ kind: 'item', label: action.name, icon: action.icon, onSelect: action.run }))
}
