import { mkdirSync, readdirSync, watch as watchFolder } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, shell } from 'electron'
import type { DesktopAnswer, DesktopExtras, DesktopIncoming } from '../../../Web/shared/desktopTrials.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { Bundled } from '../bundled.js'
import type { PageIPC } from '../fromPage.js'
import { prepareAsks, takeAsks, writeAnswer, writeWhole } from './asks.js'
import type { widgetGlance } from './glance.js'
import type { Helper } from './helper.js'
import { type LinkQueue, openedLink, takeIncoming } from './incoming.js'
import { rosterFrom, writePictures, writeRoster } from './roster.js'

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
    private readonly main: () => Electron.WebContents | null,
    /** The links macOS hands the app (main.ts). */
    private readonly links: LinkQueue,
    private readonly show: {
      /** The main window at an address of the page's. */
      openPath: (path: string) => void
      /** The ⌥Space panel. */
      panel: () => void
    }
  ) {
    this.folder = bundled.group ? join(homedir(), 'Library', 'Group Containers', bundled.group) : null
    ipc.handle('desktop:extras', null as DesktopExtras | null, () => this.state())
    ipc.handle('desktop:login', null as DesktopExtras | null, (on) => {
      app.setLoginItemSettings({ openAtLogin: on === true })
      const state = this.state()
      watch('login.set', { on: on === true, opens: state.opensAtLogin, needs_approval: state.loginNeedsApproval })
      return state
    })
    ipc.on('desktop:login-items', () => void shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension'))
    ipc.on('desktop:incoming-ready', () => {
      if (!this.ready) this.watchIncoming()
      this.ready = true
      this.look('ready')
      this.links.hand((link) => this.opened(link))
    })
    ipc.on('desktop:asked', (said) => {
      const { id, answer } = (said ?? {}) as { id?: unknown; answer?: DesktopAnswer }
      if (this.folder && answer) this.writing(() => writeAnswer(this.folder!, id, answer))
    })
    ipc.on('desktop:roster', (raw) => {
      const roster = rosterFrom(raw)
      this.writing(() => writeRoster(this.folder!, roster))
      watch('roster.written', { signed_in: roster.signedIn, chats: roster.chats.length })
    })
    ipc.on('desktop:pictures', (raw) => {
      this.writing(() => {
        watch('roster.pictures', { count: writePictures(this.folder!, raw) })
        void this.helper.ask('reloadWidgets')
      })
    })
  }

  /** Into the folder the extensions share, where there is one. */
  private writing(write: () => void) {
    if (!this.folder) return
    try {
      write()
    } catch {
      watch('problem.shared_folder')
    }
  }

  private opened(url: string) {
    const link = openedLink(url)
    watch('link.came', { kind: link?.kind ?? 'unknown' })
    switch (link?.kind) {
      case 'look':
        return this.look('link')
      case 'open':
        return this.show.openPath(link.path)
      case 'new':
        return this.show.panel()
      case 'page':
        this.show.openPath('/')
        return this.main()?.send('desktop:link', link.link)
    }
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

  /** So a share or a Shortcut comes in even if macOS doesn't pass the extension's link on. */
  private watchIncoming() {
    if (!this.folder) return
    try {
      const incoming = join(this.folder, 'Incoming')
      mkdirSync(incoming, { recursive: true })
      prepareAsks(this.folder)
      for (const [folder, waitMs] of [[incoming, 200], [join(this.folder, 'Asks'), 20]] as const) {
        let soon: ReturnType<typeof setTimeout> | null = null
        watchFolder(folder, { persistent: false, recursive: true }, () => {
          soon ??= setTimeout(() => {
            soon = null
            this.look('folder')
          }, waitMs)
        }).on('error', () => watch('incoming.not_watched'))
      }
    } catch {
      watch('incoming.not_watched')
    }
  }

  private look(why: string) {
    if (!this.folder || !this.ready) return
    const ms = stopwatch()
    const items: DesktopIncoming[] = takeIncoming(join(this.folder, 'Incoming'))
    if (items.length > 0 || why !== 'folder') watch('incoming.looked', { why, count: items.length, ms: ms() })
    for (const item of items) {
      watch('incoming.taken', { picked: item.to !== null, chars: item.text.length, files: item.files.length, bytes: item.files.reduce((sum, file) => sum + file.data.length, 0) })
      this.main()?.send('desktop:incoming', item)
    }
    for (const ask of takeAsks(this.folder)) {
      watch('shortcut.came', { what: ask.do, chars: ask.text.length || null })
      this.main()?.send('desktop:ask', ask)
    }
  }

  /** For the widget: written whole, and the widget told, only when it changed. */
  share(glance: ReturnType<typeof widgetGlance>) {
    const text = JSON.stringify(glance)
    if (!this.folder || text === this.lastGlance) return
    this.lastGlance = text
    try {
      mkdirSync(this.folder, { recursive: true })
      writeWhole(join(this.folder, 'glance.json'), JSON.stringify({ ...glance, at: Date.now() / 1000 }))
      watch('widget.written', { waiting: glance.waiting.length, working: glance.working.length })
      void this.helper.ask('reloadWidgets')
    } catch {
      watch('problem.widget_file')
    }
  }
}
