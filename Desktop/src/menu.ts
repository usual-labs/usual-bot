import { app, Menu, type MenuItemConstructorOptions, shell } from 'electron'
import { type PageCommandId, pageCommands } from './commands.js'
import { watch } from '../../Web/src/model/watch/watch.js'
import type { Windows } from './windows.js'

/** Usual Bot's guide, as Help ▸ Usual Bot Help opens it in the Mac app. */
const guide = 'https://github.com/usual-labs/usual-bot/blob/main/docs/guides/user-guide.md'

/** View ▸ Load Screens From: the app itself, a server chosen before, or another (`frontDoor.ts`). */
export interface PageChoices {
  current: string | null
  recent: readonly string[]
  choose: (page: string | null) => void
  ask: () => void
  showTrials: () => void
  showPanel: () => void
  checkForUpdate: () => void
}

/** The Mac's menu bar. Items that act on the page show the page's keys; Electron's roles do the rest. */
export function buildMenu(windows: Windows, pages: PageChoices) {
  const screens = (label: string, address: string | null): MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: pages.current === address,
    click: () => pages.choose(address)
  })
  const servers = pages.current === null || pages.recent.includes(pages.current) ? pages.recent : [pages.current, ...pages.recent]
  const page = (id: PageCommandId): MenuItemConstructorOptions => ({
    label: pageCommands[id].label,
    accelerator: pageCommands[id].accelerator,
    // The page hears the key itself (commands.ts); the menu only shows it.
    registerAccelerator: false,
    click: () => {
      watch('menu.picked', { item: id })
      windows.sendCommand(id)
    }
  })
  const history = (direction: 'back' | 'forward', label: string, accelerator: string): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => {
      const navigation = windows.front()?.webContents.navigationHistory
      if (direction === 'back' && navigation?.canGoBack()) navigation.goBack()
      if (direction === 'forward' && navigation?.canGoForward()) navigation.goForward()
    }
  })

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: pages.checkForUpdate },
        { type: 'separator' },
        page('settings'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [page('newBot'), page('newRoom'), { label: 'Quick Message', click: pages.showPanel }, { type: 'separator' }, page('openInNewWindow'), { type: 'separator' }, page('exportChat'), { type: 'separator' }, { role: 'close' }]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
        { type: 'separator' },
        page('findInChat'),
        { type: 'separator' },
        {
          label: 'Substitutions',
          submenu: [{ role: 'showSubstitutions' }, { type: 'separator' }, { role: 'toggleSmartQuotes' }, { role: 'toggleSmartDashes' }, { role: 'toggleTextReplacement' }]
        },
        { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }
      ]
    },
    {
      label: 'View',
      submenu: [
        page('toggleSidebar'),
        page('details'),
        page('terminal'),
        { type: 'separator' },
        page('stopReply'),
        { type: 'separator' },
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => windows.setZoom('reset') },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => windows.setZoom('in') },
        // ⌘= zooms in too: + shares its key on most keyboards.
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => windows.setZoom('in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => windows.setZoom('out') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        {
          label: 'Load Screens From',
          submenu: [screens('This App', null), ...servers.map((address) => screens(address.replace(/^http:\/\//, ''), address)), { type: 'separator' }, { label: 'Another Server…', click: pages.ask }]
        },
        { role: 'reload' },
        ...(app.isPackaged ? [] : ([{ role: 'toggleDevTools' }] satisfies MenuItemConstructorOptions[]))
      ]
    },
    {
      label: 'Go',
      submenu: [
        page('search'),
        { type: 'separator' },
        history('back', 'Back', 'CmdOrCtrl+['),
        history('forward', 'Forward', 'CmdOrCtrl+]'),
        { type: 'separator' },
        page('previousChat'),
        page('nextChat'),
        { type: 'separator' },
        page('routines'),
        page('library')
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Usual Bot Help', click: () => void shell.openExternal(guide) }, page('keyboardShortcuts'), { type: 'separator' }, { label: 'Trials', click: pages.showTrials }]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
