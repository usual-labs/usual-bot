import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { DesktopExtras, DesktopGlance, DesktopIncoming } from '../../../Web/shared/desktopTrials.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { Bundled } from '../bundled.js'
import type { PageIPC } from '../fromPage.js'
import type { Helper } from './helper.js'
import { takeIncoming } from './incoming.js'

/** The trial's own link type, apart from the Mac app's: an extension opens it to say something is waiting. */
export const scheme = 'usualbotdesktop'

/**
 * What macOS puts around an app: opening at login, and the Share, widget and Shortcuts extensions
 * inside the packaged app (Desktop/extensions). They and the app meet in one folder, an app group
 * named after the signing team, which macOS gives only to apps signed with that team's certificate.
 */
export class Extras {
  private readonly folder: string | null
  private ready = false
  private lastGlance = ''

  constructor(
    ipc: PageIPC,
    bundled: Bundled,
    private readonly helper: Helper,
    private readonly main: () => Electron.WebContents | null
  ) {
    this.folder = bundled.group ? join(homedir(), 'Library', 'Group Containers', bundled.group) : null
    ipc.handle('desktop:extras', null as DesktopExtras | null, () => this.state())
    ipc.handle('desktop:login', null as DesktopExtras | null, (on) => {
      app.setLoginItemSettings({ openAtLogin: on === true })
      const state = this.state()
      watch('login.set', { on: on === true, opens: state.opensAtLogin, needs_approval: state.loginNeedsApproval })
      return state
    })
    ipc.on('desktop:incoming-ready', () => {
      this.ready = true
      this.look('ready')
    })
    app.on('open-url', (event, url) => {
      event.preventDefault()
      // The link only says "look": what was shared is never in it, so a web page can't send anything.
      if (url.startsWith(`${scheme}:`)) this.look('link')
    })
  }

  state(): DesktopExtras {
    const login = app.getLoginItemSettings()
    return { packaged: app.isPackaged, opensAtLogin: login.openAtLogin, loginNeedsApproval: login.status === 'requires-approval', extensions: this.extensions(), shared: this.folder !== null }
  }

  private extensions(): string[] {
    const contents = join(process.resourcesPath, '..')
    return ['PlugIns', 'Extensions'].flatMap((name) => {
      try {
        return readdirSync(join(contents, name)).filter((entry) => entry.endsWith('.appex'))
      } catch {
        return []
      }
    })
  }

  private look(why: string) {
    if (!this.folder || !this.ready) return
    const ms = stopwatch()
    const items: DesktopIncoming[] = takeIncoming(join(this.folder, 'Incoming'))
    watch('incoming.looked', { why, count: items.length, ms: ms() })
    for (const item of items) {
      watch('incoming.taken', { from: item.from, chars: item.text.length, files: item.files.length, bytes: item.files.reduce((sum, file) => sum + file.data.length, 0) })
      this.main()?.send('desktop:incoming', item)
    }
  }

  /** For the widget: written whole, and the widget told, only when it changed. */
  share(glance: DesktopGlance) {
    const text = JSON.stringify(glance)
    if (!this.folder || text === this.lastGlance) return
    this.lastGlance = text
    try {
      mkdirSync(this.folder, { recursive: true })
      const path = join(this.folder, 'glance.json')
      writeFileSync(`${path}.tmp`, JSON.stringify({ ...glance, at: Date.now() / 1000 }))
      renameSync(`${path}.tmp`, path)
      watch('widget.written', { waiting: glance.waiting.length, working: glance.working.length })
      void this.helper.ask('reloadWidgets')
    } catch {
      watch('problem.widget_file')
    }
  }
}
