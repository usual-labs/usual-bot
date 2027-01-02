import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, BrowserWindow, desktopCapturer, type NativeImage, nativeImage, shell, systemPreferences } from 'electron'
import type { DesktopGrab, DesktopGrabKind, DesktopPermission, DesktopView } from '../../../Web/shared/desktopMac.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import type { Helper } from './helper.js'
import type { QuickPanel } from './quickPanel.js'
import { pictureable } from './views.js'

/** Enough to read a window of text, and well under the gateway's limits. */
const maxPixels = 2560

const panes: Record<DesktopPermission, string> = { accessibility: 'Privacy_Accessibility', inputMonitoring: 'Privacy_ListenEvent', screenRecording: 'Privacy_ScreenCapture' }

const isPermission = (value: unknown): value is DesktopPermission => typeof value === 'string' && value in panes

const isKind = (value: unknown): value is DesktopGrabKind => value === 'window' || value === 'area' || value === 'text'

/** Drag out an area, or Esc. No sound, and never a window: that's the other choice. */
const pickArea = (file: string) => promisify(execFile)('/usr/sbin/screencapture', ['-i', '-s', '-x', '-t', 'png', file])

/** Small enough to send, whatever the screen's size. */
function png(image: NativeImage): Buffer {
  const { width, height } = image.getSize()
  const longest = Math.max(width, height)
  if (longest <= maxPixels) return image.toPNG()
  return image.resize(width >= height ? { width: maxPixels, quality: 'best' } : { height: maxPixels, quality: 'best' }).toPNG()
}

/**
 * What the panel can add from the screen, only when you ask: the text selected in the app you were
 * in, a picture of its window, or an area you drag out. A chat's message box has the area too, and a
 * window or screen picked by name. The helper reads the text; the window's
 * picture is Electron's, which pictures every window to give one, so its time is in the log; macOS's
 * own `screencapture` picks the area, as Electron can't draw over other apps' screens as well.
 */
export class Grabs {
  constructor(
    ipc: PageIPC,
    private readonly helper: Helper,
    private readonly panel: QuickPanel,
    private readonly settings: SettingsFile,
    /** Push to talk's key waits on Input Monitoring. */
    private readonly allowed: (permission: DesktopPermission) => void
  ) {
    ipc.handle<DesktopGrab>('desktop:grab', { kind: 'failed', why: 'failed' }, async (what) => {
      const ms = stopwatch()
      if (!isKind(what)) return { kind: 'failed', why: 'failed' }
      const grab = await { text: () => this.text(), window: () => this.picture(), area: () => this.area() }[what]()
      watch('grab.done', {
        what,
        result: grab.kind,
        why: grab.kind === 'failed' ? grab.why : null,
        permission: grab.kind === 'needs' ? grab.permission : null,
        size: grab.kind === 'text' ? grab.text.length : grab.kind === 'picture' ? grab.png.length : null,
        ms: ms()
      })
      return grab
    })
    ipc.handle<DesktopView[] | null>('desktop:views', [], () => this.views())
    ipc.handle<DesktopGrab>('desktop:picture-of', { kind: 'failed', why: 'failed' }, (id) => (typeof id === 'string' ? this.pictureOf(id) : { kind: 'failed', why: 'failed' }))
    ipc.handle('desktop:allow', false, (permission) => (isPermission(permission) ? this.panel.holding(() => this.allow(permission)) : false))
  }

  /** macOS says only yes or no; whether it has asked is ours to remember. */
  private needs(permission: DesktopPermission): DesktopGrab {
    return { kind: 'needs', permission, asked: this.settings.get().asked?.includes(permission) ?? false }
  }

  private async text(): Promise<DesktopGrab> {
    if (!systemPreferences.isTrustedAccessibilityClient(false)) return this.needs('accessibility')
    const reply = await this.helper.ask('selectedText')
    if (!reply) return { kind: 'failed', why: 'noHelper' }
    if (reply.why === 'permission') return this.needs('accessibility')
    if (!reply.ok || !reply.text) return { kind: 'failed', why: 'nothing', app: reply.app ?? null }
    return { kind: 'text', text: reply.text, app: reply.app ?? null }
  }

  private async picture(): Promise<DesktopGrab> {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return this.needs('screenRecording')
    const { front } = this.panel
    if (!front) return { kind: 'failed', why: this.helper.isRunning ? 'nothing' : 'noHelper' }
    try {
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: maxPixels, height: maxPixels } })
      watch('grab.windows', { count: sources.length })
      // `window:<the window server's number>:<n>`.
      const source = sources.find((candidate) => candidate.id.split(':')[1] === String(front.window))
      if (!source || source.thumbnail.isEmpty()) return { kind: 'failed', why: 'gone', app: front.app }
      return { kind: 'picture', png: source.thumbnail.toPNG(), app: front.app }
    } catch {
      return { kind: 'failed', why: 'failed' }
    }
  }

  private async views(): Promise<DesktopView[] | null> {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return null
    const ms = stopwatch()
    // No pictures yet: only what's picked has one taken.
    const sources = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: true }).catch(() => [])
    const own = BrowserWindow.getAllWindows().map((window) => window.getMediaSourceId())
    const views = pictureable(
      sources.map(({ id, name, appIcon }) => ({ id, name, icon: appIcon && !appIcon.isEmpty() ? appIcon.resize({ width: 32, height: 32, quality: 'best' }).toDataURL() : null })),
      own
    )
    watch('grab.views', { count: views.length, ms: ms() })
    return views
  }

  private async pictureOf(id: string): Promise<DesktopGrab> {
    const ms = stopwatch()
    const sources = await desktopCapturer.getSources({ types: [id.startsWith('screen:') ? 'screen' : 'window'], thumbnailSize: { width: maxPixels, height: maxPixels } }).catch(() => [])
    const source = sources.find((candidate) => candidate.id === id)
    watch('grab.picture_of', { found: source !== undefined, ms: ms() })
    if (!source || source.thumbnail.isEmpty()) return { kind: 'failed', why: 'gone' }
    return { kind: 'picture', png: source.thumbnail.toPNG(), app: null }
  }

  /** The panel steps aside while you drag. The picture is a file only for as long as it takes to read it. */
  private async area(): Promise<DesktopGrab> {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return this.needs('screenRecording')
    const file = join(app.getPath('temp'), `usual-bot-area-${randomUUID()}.png`)
    try {
      await this.panel.aside(() => pickArea(file))
      const image = nativeImage.createFromPath(file)
      // Esc leaves no file.
      return image.isEmpty() ? { kind: 'cancelled' } : { kind: 'picture', png: png(image), app: null }
    } catch {
      return { kind: 'failed', why: 'failed' }
    } finally {
      await rm(file, { force: true })
    }
  }

  /** Has macOS ask if it never has; choosing a key again doesn't open System Settings. */
  async askOnce(permission: DesktopPermission) {
    if (!this.settings.get().asked?.includes(permission)) await this.allow(permission)
  }

  /** Has macOS ask the first time; after that only System Settings can change the answer. */
  async allow(permission: DesktopPermission): Promise<boolean> {
    const asked = this.settings.get().asked ?? []
    const first = !asked.includes(permission)
    watch('permission.asked', { permission, first })
    if (first) this.settings.set({ asked: [...asked, permission] })
    if (!first) await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${panes[permission]}`)
    else if (permission === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true)
    else if (permission === 'inputMonitoring') await this.helper.ask('ask', { permission })
    // The first picture asked for is what makes macOS ask about Screen Recording.
    else await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => [])
    const allowed = await this.isAllowed(permission)
    watch('permission.answer', { permission, allowed })
    if (allowed) this.allowed(permission)
    return allowed
  }

  private async isAllowed(permission: DesktopPermission): Promise<boolean> {
    if (permission === 'accessibility') return systemPreferences.isTrustedAccessibilityClient(false)
    if (permission === 'screenRecording') return systemPreferences.getMediaAccessStatus('screen') === 'granted'
    return (await this.helper.ask('status'))?.inputMonitoring ?? false
  }
}
