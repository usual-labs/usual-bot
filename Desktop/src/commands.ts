/**
 * The menu bar's items that act on the page: each is an ID in the page's table
 * (Web/src/features/shell/keyboard.ts, `desktopShortcuts`) and the key the menu shows for it. The
 * page hears the key itself, so these accelerators are shown but not registered: one press, one
 * action. Web/tests/shell/desktopMenu.test.ts checks they match the page's keys. The page says which
 * of them can do something now, and what the ones that change are called (`menuState.ts`).
 */
export interface PageCommand {
  label: string
  /** None: the item has no key. */
  accelerator?: string
  /** An item with a tick. */
  ticks?: boolean
}

const commands = {
  settings: { label: 'Settings', accelerator: 'CmdOrCtrl+,' },
  checkHermes: { label: 'Check Hermes' },
  plugins: { label: 'Connect Apps' },
  addPhone: { label: 'Add iPhone' },
  askHermes: { label: 'Ask Hermes' },
  newBot: { label: 'New Bot', accelerator: 'CmdOrCtrl+N' },
  newRoom: { label: 'New Room', accelerator: 'Shift+CmdOrCtrl+N' },
  openInNewWindow: { label: 'Open in New Window', accelerator: 'Alt+CmdOrCtrl+O' },
  copyChatLink: { label: 'Copy Link to Chat' },
  bringOver: { label: 'Bring Over from Another Bot' },
  exportChat: { label: 'Export Chat', accelerator: 'Shift+CmdOrCtrl+E' },
  openEditor: { label: 'Open in Editor', accelerator: 'Alt+CmdOrCtrl+E' },
  findInChat: { label: 'Find in Chat', accelerator: 'CmdOrCtrl+F' },
  findNext: { label: 'Find Next', accelerator: 'CmdOrCtrl+G' },
  findPrevious: { label: 'Find Previous', accelerator: 'Shift+CmdOrCtrl+G' },
  toggleSidebar: { label: 'Collapse Sidebar', accelerator: 'Ctrl+CmdOrCtrl+S' },
  unreadOnly: { label: 'Show Unread Only', ticks: true },
  markAllRead: { label: 'Mark All as Read' },
  togglePane: { label: 'Show Side Pane', accelerator: 'Alt+CmdOrCtrl+S' },
  newTab: { label: 'New Tab', accelerator: 'CmdOrCtrl+T' },
  closeTab: { label: 'Close Tab', accelerator: 'CmdOrCtrl+W' },
  previousTab: { label: 'Previous Tab', accelerator: 'Shift+CmdOrCtrl+[' },
  nextTab: { label: 'Next Tab', accelerator: 'Shift+CmdOrCtrl+]' },
  details: { label: 'Show Profile', accelerator: 'CmdOrCtrl+I' },
  terminal: { label: 'Show Terminal', accelerator: 'CmdOrCtrl+J' },
  allowed: { label: 'What You’ve Allowed' },
  stopReply: { label: 'Stop Reply', accelerator: 'CmdOrCtrl+.' },
  search: { label: 'Search', accelerator: 'CmdOrCtrl+K' },
  previousOfYours: { label: 'Your Previous Message', accelerator: 'Alt+Up' },
  nextOfYours: { label: 'Your Next Message', accelerator: 'Alt+Down' },
  previousChat: { label: 'Previous Chat', accelerator: 'Ctrl+Shift+Tab' },
  nextChat: { label: 'Next Chat', accelerator: 'Ctrl+Tab' },
  routines: { label: 'Routines', accelerator: 'Shift+CmdOrCtrl+R' },
  library: { label: 'Library', accelerator: 'Shift+CmdOrCtrl+L' },
  keyboardShortcuts: { label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/' },
  markSlowMoment: { label: 'Mark a Slow Moment', accelerator: 'Shift+CmdOrCtrl+M' },
  reportProblem: { label: 'Report a Problem' }
} satisfies Record<string, PageCommand>

export type PageCommandId = keyof typeof commands

export const pageCommands: Record<PageCommandId, PageCommand> = commands
