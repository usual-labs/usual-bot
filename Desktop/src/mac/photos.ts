import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, BrowserWindow, type WebContents } from 'electron'
import type { DesktopPhotos } from '../../../Web/shared/desktopMac.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import { helperPath } from './helper.js'
import { photoLine, type PhotoLine } from './photoLines.js'

/** The most a chat sends in one file (`sizeLimit`). A longer video isn't read at all. */
const mostBytes = 50 * 1024 * 1024

/**
 * Apple's photo picker over a window of the app's, in a process of the helper's own. What you pick is
 * copied to a folder, read and deleted. One at a time: asked again, it comes to the front.
 */
export class Photos {
  private picker: ChildProcessWithoutNullStreams | null = null

  constructor(ipc: PageIPC) {
    ipc.handle<DesktopPhotos>('desktop:photos', { kind: 'failed' }, (_, sender) => this.pick(sender))
  }

  private async pick(sender: WebContents): Promise<DesktopPhotos> {
    if (this.picker) {
      this.picker.stdin.write('\n')
      return { kind: 'cancelled' }
    }
    const window = BrowserWindow.fromWebContents(sender)
    if (!window || !existsSync(helperPath())) return { kind: 'failed' }
    const ms = stopwatch()
    const { x, y, width, height } = window.getBounds()
    const folder = await mkdtemp(join(app.getPath('temp'), 'usual-bot-photos-'))
    try {
      const last = await this.run([folder, x, y, width, height].map(String), sender)
      const files = await Promise.all((last?.files ?? []).map(async ({ file, name }) => ({ name, data: await read(join(folder, file)) })))
      watch('photos.picked', { files: files.length, failed: last?.failed ?? 0, ms: ms() })
      return last ? { kind: 'picked', files, failed: last.failed ?? 0 } : { kind: 'cancelled' }
    } catch {
      watch('problem.photos')
      return { kind: 'failed' }
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }

  /** What it said last, once it has ended; `null` when nothing was picked. */
  private run(details: string[], sender: WebContents): Promise<PhotoLine | null> {
    return new Promise((resolve, reject) => {
      const picker = spawn(helperPath(), ['photos', ...details], { stdio: 'pipe' })
      this.picker = picker
      let last: PhotoLine | null = null
      const close = () => picker.stdin.end()
      sender.once('destroyed', close)
      picker.stdin.on('error', () => undefined)
      picker.stderr.resume()
      createInterface({ input: picker.stdout }).on('line', (text) => {
        const line = photoLine(text)
        if (line?.coming !== undefined && !sender.isDestroyed()) sender.send('desktop:photos-coming', line.coming)
        if (line?.files) last = line
      })
      const ended = () => {
        if (this.picker === picker) this.picker = null
        if (!sender.isDestroyed()) sender.off('destroyed', close)
      }
      picker.on('error', (error) => {
        ended()
        reject(error)
      })
      // `close`, not `exit`: every line is read by then.
      picker.on('close', (code) => {
        ended()
        if (code === 0) resolve(last)
        else reject(new Error('The photo picker stopped.'))
      })
    })
  }
}

async function read(path: string): Promise<Uint8Array | null> {
  return (await stat(path)).size > mostBytes ? null : readFile(path)
}
