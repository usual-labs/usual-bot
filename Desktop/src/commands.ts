/**
 * The menu bar's items that act on the page: each is a shortcut ID in the page's table
 * (Web/src/features/shell/keyboard.ts, `desktopShortcuts`) and the key the menu shows for it. The
 * page hears the key itself, so these accelerators are shown but not registered: one press, one
 * action. Web/tests/shell/desktopMenu.test.ts checks they match the page's keys.
 */
export interface PageCommand {
  label: string
  accelerator: string
}

export const pageCommands = {
  settings: { label: 'Settings…', accelerator: 'CmdOrCtrl+,' },
  newBot: { label: 'New Bot…', accelerator: 'CmdOrCtrl+N' },
  newRoom: { label: 'New Room…', accelerator: 'Shift+CmdOrCtrl+N' },
  newChat: { label: 'New Chat…', accelerator: 'Alt+CmdOrCtrl+N' },
  openInNewWindow: { label: 'Open in New Window', accelerator: 'Alt+CmdOrCtrl+O' },
  exportChat: { label: 'Export Chat…', accelerator: 'Shift+CmdOrCtrl+E' },
  findInChat: { label: 'Find in Chat…', accelerator: 'CmdOrCtrl+F' },
  toggleSidebar: { label: 'Collapse Sidebar', accelerator: 'Ctrl+CmdOrCtrl+S' },
  details: { label: 'Show Profile or Details', accelerator: 'CmdOrCtrl+I' },
  terminal: { label: 'Show or Hide Terminal', accelerator: 'CmdOrCtrl+J' },
  stopReply: { label: 'Stop Reply', accelerator: 'CmdOrCtrl+.' },
  search: { label: 'Search…', accelerator: 'CmdOrCtrl+K' },
  previousChat: { label: 'Previous Chat', accelerator: 'Ctrl+Shift+Tab' },
  nextChat: { label: 'Next Chat', accelerator: 'Ctrl+Tab' },
  routines: { label: 'Routines', accelerator: 'Shift+CmdOrCtrl+R' },
  library: { label: 'Library', accelerator: 'Shift+CmdOrCtrl+L' },
  keyboardShortcuts: { label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/' }
} satisfies Record<string, PageCommand>

export type PageCommandId = keyof typeof pageCommands
