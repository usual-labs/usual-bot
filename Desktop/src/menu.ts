import { app, Menu, type MenuItem, type MenuItemConstructorOptions, shell, type WebContents } from 'electron'
import { type PageCommandId, pageCommands } from './commands.js'
import type { DesktopMenuChoice, DesktopMenuState } from '../../Web/shared/desktop.js'
import { watch } from '../../Web/src/model/watch/watch.js'
import { usualLink } from '../../Web/shared/usualLinks.js'
import type { PageIPC } from './fromPage.js'
import { closesTab, menuStateFrom, needsRebuild } from './menuState.js'
import type { Windows } from './windows.js'

/** Usual Bot's guide, as Help ▸ Usual Bot Help opens it in the Mac app. */
const guide = usualLink('bot-guide', 'mac')

/** View ▸ Load Screens From: the app itself, a server chosen before, or another (`frontDoor.ts`). */
export interface PageChoices {
  readonly current: string | null
  readonly recent: readonly string[]
  choose: (page: string | null) => void
  ask: () => void
  showPanel: () => void
  checkForUpdate: () => void
  /** While the app draws without the graphics chip after crashes (`graphics.ts`): the way back. */
  restartWithGraphics: (() => void) | null
}

const ids = Object.keys(pageCommands) as PageCommandId[]

/**
 * The Mac's menu bar. Items that act on the page show the page's keys and are on while the page says
 * they'd do something (`menuState.ts`), for the window in front; Electron's roles do the rest.
 */
export class MenuBar {
  /** What each window's page said. One that says nothing (screens from an older server) has every item on. */
  private readonly said = new Map<number, DesktopMenuState>()
  private built: DesktopMenuState | null = null

  constructor(
    private readonly windows: Windows,
    private readonly pages: PageChoices,
    ipc: PageIPC
  ) {
    ipc.on('desktop:menu', (value, sender) => {
      if (!this.said.has(sender.id)) sender.once('destroyed', () => this.said.delete(sender.id))
      this.said.set(sender.id, menuStateFrom(value))
      this.show()
    })
    app.on('browser-window-focus', () => this.show())
    this.build()
  }

  private get front(): WebContents | null {
    const window = this.windows.front()
    return window && !window.isDestroyed() ? window.webContents : null
  }

  private get state(): DesktopMenuState | null {
    return this.front ? (this.said.get(this.front.id) ?? null) : null
  }

  /** The menu as the window in front has it. Turning items on and off leaves a menu that's open alone. */
  private show() {
    const { state } = this
    if (state === null || this.built === null ? state !== this.built : needsRebuild(this.built, state)) return this.build()
    this.built = state
    const menu = Menu.getApplicationMenu()
    if (menu) this.turnOn(menu)
  }

  private turnOn(menu: Menu) {
    const { state } = this
    const set = (id: string, change: (item: MenuItem) => void) => {
      const item = menu.getMenuItemById(id)
      if (item) change(item)
    }
    for (const id of ids) {
      set(id, (item) => {
        item.enabled = state?.on.includes(id) ?? true
        if (pageCommands[id].ticks) item.checked = state?.ticked.includes(id) ?? false
      })
    }
    const history = this.front?.navigationHistory
    set('back', (item) => (item.enabled = history?.canGoBack() ?? false))
    set('forward', (item) => (item.enabled = history?.canGoForward() ?? false))
  }

  private send(command: string) {
    watch('menu.picked', { item: command.split(':')[0] })
    this.windows.sendCommand(command)
  }

  private zoom(change: 'in' | 'out' | 'reset') {
    // An open picture or table has the zoom.
    if (this.state?.zoomsPage === false) this.send(`zoom:${change}`)
    else this.windows.setZoom(change)
  }

  /** Built again when a name in it changes: the only things Electron can change in place are on, ticked and shown. */
  build() {
    const { state, pages } = this
    this.built = state
    const page = (id: PageCommandId): MenuItemConstructorOptions => ({
      id,
      label: state?.labels[id] ?? pageCommands[id].label,
      ...(pageCommands[id].ticks && { type: 'checkbox' as const }),
      ...(pageCommands[id].accelerator && {
        accelerator: pageCommands[id].accelerator,
        // The page hears the key itself (commands.ts); the menu only shows it.
        registerAccelerator: false
      }),
      click: () => this.send(id)
    })
    const history = (direction: 'back' | 'forward', label: string, accelerator: string): MenuItemConstructorOptions => ({
      id: direction,
      label,
      accelerator,
      click: () => {
        const navigation = this.front?.navigationHistory
        if (direction === 'back' && navigation?.canGoBack()) navigation.goBack()
        if (direction === 'forward' && navigation?.canGoForward()) navigation.goForward()
      }
    })
    const choice = (item: DesktopMenuChoice): MenuItemConstructorOptions => {
      if (item.label === undefined) return { type: 'separator' }
      if (item.entries) return { label: item.label, enabled: !item.off, submenu: item.entries.map(choice) }
      return {
        label: item.label,
        enabled: item.id !== undefined && !item.off,
        ...(item.ticked !== undefined && { type: 'checkbox' as const, checked: item.ticked }),
        click: () => item.id !== undefined && this.send(`notifications:${item.id}`)
      }
    }
    const screens = (label: string, address: string | null): MenuItemConstructorOptions => ({
      label,
      type: 'radio',
      checked: pages.current === address,
      click: () => pages.choose(address)
    })
    // Its key is the menu's too: a PDF beside the chat is a page of its own, which keeps keys from ours.
    const closeTab: MenuItemConstructorOptions = { ...page('closeTab'), registerAccelerator: true }
    const servers = pages.current === null || pages.recent.includes(pages.current) ? pages.recent : [pages.current, ...pages.recent]
    const notifications = state?.notifications ?? []

    const template: MenuItemConstructorOptions[] = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { label: 'Check for Updates', click: pages.checkForUpdate },
          { type: 'separator' },
          page('settings'),
          page('checkHermes'),
          page('plugins'),
          page('addPhone'),
          { type: 'separator' },
          page('askHermes'),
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
        submenu: [
          page('newBot'),
          page('newRoom'),
          page('newTab'),
          { label: 'Quick Message', click: pages.showPanel },
          { type: 'separator' },
          page('openInNewWindow'),
          page('copyChatLink'),
          { type: 'separator' },
          page('bringOver'),
          page('exportChat'),
          page('openEditor'),
          { type: 'separator' },
          ...(closesTab(state) ? [closeTab, { role: 'close', accelerator: 'Shift+CmdOrCtrl+W' } satisfies MenuItemConstructorOptions] : [{ role: 'close' } satisfies MenuItemConstructorOptions])
        ]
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
          page('findNext'),
          page('findPrevious'),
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
          page('unreadOnly'),
          page('markAllRead'),
          { type: 'separator' },
          page('togglePane'),
          page('details'),
          page('terminal'),
          { label: 'Notifications', enabled: notifications.length > 0, submenu: notifications.map(choice) },
          page('allowed'),
          { type: 'separator' },
          page('stopReply'),
          { type: 'separator' },
          { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => this.zoom('reset') },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => this.zoom('in') },
          // ⌘= zooms in too: + shares its key on most keyboards.
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => this.zoom('in') },
          { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => this.zoom('out') },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { type: 'separator' },
          { role: 'reload' },
          // While developing: the screens as they're written, from `pnpm live`'s server.
          ...(app.isPackaged
            ? []
            : ([
                {
                  label: 'Load Screens From',
                  submenu: [screens('This App', null), ...servers.map((address) => screens(address.replace(/^http:\/\//, ''), address)), { type: 'separator' }, { label: 'Another Server', click: pages.ask }]
                },
                { role: 'toggleDevTools' }
              ] satisfies MenuItemConstructorOptions[]))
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
          page('previousOfYours'),
          page('nextOfYours'),
          { type: 'separator' },
          page('previousChat'),
          page('nextChat'),
          { type: 'separator' },
          page('previousTab'),
          page('nextTab'),
          { type: 'separator' },
          page('routines'),
          ...(state?.chats.length ? [{ type: 'separator' } satisfies MenuItemConstructorOptions] : []),
          // ⌘1 to ⌘9, which the page hears too.
          ...(state?.chats ?? []).map((name, index): MenuItemConstructorOptions => ({
            label: name,
            accelerator: `CmdOrCtrl+${index + 1}`,
            registerAccelerator: false,
            click: () => this.send(`goToChat:${index + 1}`)
          }))
        ]
      },
      {
        role: 'window',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, page('library'), { type: 'separator' }, { role: 'front' }]
      },
      {
        role: 'help',
        submenu: [
          { label: 'Usual Bot Help', click: () => void shell.openExternal(guide) },
          page('keyboardShortcuts'),
          { type: 'separator' },
          page('markSlowMoment'),
          page('reportProblem'),
          ...(pages.restartWithGraphics ? [{ label: 'Restart with Graphics Acceleration', click: pages.restartWithGraphics }] : [])
        ]
      }
    ]
    const menu = Menu.buildFromTemplate(template)
    this.turnOn(menu)
    Menu.setApplicationMenu(menu)
  }
}
