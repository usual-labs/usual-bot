import { join } from 'node:path'
import { app, Menu, type MenuItemConstructorOptions, nativeImage, Tray } from 'electron'
import type { DesktopGlance, DesktopWaitingAnswer, DesktopWaitingRow } from '../../../Web/shared/desktopTrials.js'
import { watch } from '../../../Web/src/model/watch/watch.js'
import { markKey, type RunningTrial } from '../trials/desk.js'
import { waitingItems } from './glance.js'

export interface MenuBarState {
  glance: DesktopGlance
  isLocked: boolean
  /** The ⌥Space panel's key, and push to talk's line, when there is one. */
  panelKey: string | null
  talk: string | null
  trial: RunningTrial | null
}

export interface MenuBarActions {
  openPath: (path: string) => void
  answer: (answer: DesktopWaitingAnswer) => void
  unlock: () => void
  showPanel: () => void
  showApp: () => void
  showSettings: () => void
  reportProblem: () => void
  mark: () => void
}

/**
 * The menu bar item (App/macOS/MenuBarItem.swift): how many things wait on you beside the icon, and
 * in its menu what waits, answered there, and the ways in while no window is open.
 */
export class MenuBarItem {
  private readonly tray: Tray
  private last = ''

  constructor(private readonly actions: MenuBarActions) {
    const image = nativeImage.createFromPath(join(app.getAppPath(), 'assets', 'menuBarTemplate.png'))
    image.setTemplateImage(true)
    this.tray = new Tray(image)
    this.tray.setToolTip('Usual Bot')
    this.tray.on('click', () => watch('menubar.opened'))
  }

  /** Built again only when something in it changed: an open menu would close. */
  show(state: MenuBarState) {
    const key = JSON.stringify(state)
    if (key === this.last) return
    this.last = key
    const { glance, trial, actions } = { ...state, actions: this.actions }
    const count = glance.signedIn ? glance.waiting.length : 0
    this.tray.setTitle(count > 0 ? ` ${count}` : '')
    this.tray.setToolTip(count > 0 ? `Usual Bot, ${count} waiting on you` : 'Usual Bot')
    const line = (label: string): MenuItemConstructorOptions => ({ label, enabled: false })
    const waiting = waitingItems(glance, state.isLocked).map((item): MenuItemConstructorOptions => {
      if (item.kind === 'header') return line(item.label)
      if (item.kind === 'unlock') return { label: item.label, click: actions.unlock }
      if (item.kind === 'more') return { label: item.label, click: actions.showPanel }
      return this.row(item.row, glance.online)
    })
    const template: MenuItemConstructorOptions[] = [
      ...waiting,
      ...(waiting.length > 0 ? ([{ type: 'separator' }] satisfies MenuItemConstructorOptions[]) : []),
      ...(trial ? ([line(`Trial ${trial.number}: ${trial.title}`), { label: `Mark This Moment (${markKey.label})`, click: actions.mark }, { type: 'separator' }] satisfies MenuItemConstructorOptions[]) : []),
      { label: state.panelKey ? `Quick Message (${state.panelKey})` : 'Quick Message', click: actions.showPanel },
      ...(state.talk ? [line(state.talk)] : []),
      { label: 'Open Usual Bot', click: actions.showApp },
      { label: 'Settings', click: actions.showSettings },
      { label: 'Report a Problem', click: actions.reportProblem },
      { type: 'separator' },
      { label: 'Quit Usual Bot', accelerator: 'Command+Q', registerAccelerator: false, click: () => app.quit() }
    ]
    this.tray.setContextMenu(Menu.buildFromTemplate(template))
  }

  /**
   * An approval opens to its command, Allow Once and Don't Allow; a room's reply that stopped, to
   * Try Again. Each can open its chat, and the rest open it when chosen. Offline, only opening works.
   */
  private row(row: DesktopWaitingRow, online: boolean): MenuItemConstructorOptions {
    const open = () => this.actions.openPath(row.path)
    if (row.action === 'open') return { label: row.title, click: open }
    const answer = (label: string, choice: DesktopWaitingAnswer['choice']): MenuItemConstructorOptions => ({ label, enabled: online, click: () => this.actions.answer({ id: row.id, choice }) })
    return {
      label: row.title,
      submenu: [
        ...(row.detail ? ([{ label: row.detail, enabled: false }, { type: 'separator' }] satisfies MenuItemConstructorOptions[]) : []),
        ...(row.action === 'approve' ? [answer('Allow Once', 'once'), answer('Don’t Allow', 'deny')] : [answer('Try Again', 'retry')]),
        { type: 'separator' },
        { label: /\/r\/[^/]+$/.test(row.path) ? 'Open Room' : 'Open Chat', click: open }
      ]
    }
  }
}
