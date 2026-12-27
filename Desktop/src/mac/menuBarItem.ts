import { join } from 'node:path'
import { app, Menu, type MenuItemConstructorOptions, nativeImage, Tray } from 'electron'
import type { DesktopGlance } from '../../../Web/shared/desktopTrials.js'
import { watch } from '../../../Web/src/model/watch/watch.js'
import { markKey, type RunningTrial } from '../trials/desk.js'
import { glanceItems } from './glance.js'

export interface MenuBarState {
  glance: DesktopGlance
  /** The ⌥Space panel's key, and push to talk's line, when there is one. */
  panelKey: string | null
  talk: string | null
  trial: RunningTrial | null
}

export interface MenuBarActions {
  openPath: (path: string) => void
  showPanel: () => void
  showApp: () => void
  openTrials: () => void
  mark: () => void
}

/**
 * The menu bar item (App/macOS/MenuBarItem.swift): how many things wait on you beside the icon, and
 * in its menu what waits, what the Bots are doing, and the ways in while no window is open.
 */
export class MenuBarItem {
  private readonly tray: Tray
  private last = ''

  constructor(private readonly actions: MenuBarActions) {
    const image = nativeImage.createFromPath(join(app.getAppPath(), 'assets', 'menuBarTemplate.png'))
    image.setTemplateImage(true)
    this.tray = new Tray(image)
    this.tray.setToolTip('Usual Bot Desktop')
    this.tray.on('click', () => watch('menubar.opened'))
  }

  /** Built again only when something in it changed: an open menu would close. */
  show(state: MenuBarState) {
    const key = JSON.stringify(state)
    if (key === this.last) return
    this.last = key
    const { glance, trial } = state
    this.tray.setTitle(glance.waiting.length > 0 ? ` ${glance.waiting.length}` : '')
    const line = (label: string): MenuItemConstructorOptions => ({ label, enabled: false })
    const items = glanceItems(glance).map((item): MenuItemConstructorOptions => {
      if (item.path === null) return line(item.label)
      const { path } = item
      return { label: item.label, click: () => this.actions.openPath(path) }
    })
    const template: MenuItemConstructorOptions[] = [
      ...items,
      { type: 'separator' },
      ...(trial ? ([line(`Trial ${trial.number}: ${trial.title}`), { label: `Mark This Moment (${markKey.label})`, click: this.actions.mark }, { type: 'separator' }] satisfies MenuItemConstructorOptions[]) : []),
      { label: state.panelKey ? `Quick Message (${state.panelKey})` : 'Quick Message', click: this.actions.showPanel },
      ...(state.talk ? [line(state.talk)] : []),
      { label: 'Open Usual Bot', click: this.actions.showApp },
      { label: 'Trials', click: this.actions.openTrials },
      { type: 'separator' },
      { label: 'Quit Usual Bot Desktop', click: () => app.quit() }
    ]
    this.tray.setContextMenu(Menu.buildFromTemplate(template))
  }
}
