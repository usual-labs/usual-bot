import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, ShareMenu, shell } from 'electron'
import { watch } from '../../Web/src/model/watch/watch.js'
import { bytesFrom, fileNameFrom, quarantineMark, webAddressFrom } from './fileName.js'
import type { PageIPC } from './fromPage.js'

/**
 * A file you're looking at, handed to the Mac: its Share menu, Quick Look, Preview, or the app that
 * opens it. All need a file on disk, so it's a copy in a temporary folder only you can read, gone
 * when the app quits.
 */
export function startHandOff(ipc: PageIPC) {
  const folders: string[] = []
  const copyOf = async (raw: unknown): Promise<string | null> => {
    const { name, data } = (raw ?? {}) as { name?: unknown; data?: unknown }
    const bytes = bytesFrom(data)
    if (!bytes) return null
    const folder = await mkdtemp(join(app.getPath('temp'), 'usual-bot-'))
    folders.push(folder)
    const path = join(folder, fileNameFrom(name))
    await writeFile(path, bytes, { mode: 0o600 })
    return path
  }
  ipc.on('desktop:share-file', (raw, sender) => {
    void copyOf(raw).then(
      (path) => {
        if (path) new ShareMenu({ filePaths: [path] }).popup({ window: BrowserWindow.fromWebContents(sender) ?? undefined })
      },
      () => watch('problem.share_file', {})
    )
  })
  ipc.on('desktop:share-files', (raw, sender) => {
    if (!Array.isArray(raw)) return
    void Promise.all(raw.slice(0, 4).map(copyOf)).then(
      (paths) => {
        const filePaths = paths.filter((path) => path !== null)
        if (filePaths.length > 0) new ShareMenu({ filePaths }).popup({ window: BrowserWindow.fromWebContents(sender) ?? undefined })
      },
      () => watch('problem.share_file', {})
    )
  })
  ipc.on('desktop:open-in-preview', (raw) => {
    void copyOf(raw).then(
      (path) => {
        if (!path) return
        // Without Preview, whatever opens pictures here.
        execFile('/usr/bin/open', ['-b', 'com.apple.Preview', path], (error) => {
          if (error) execFile('/usr/bin/open', [path], () => undefined)
        })
      },
      () => watch('problem.open_in_preview', {})
    )
  })
  ipc.on('desktop:quick-look', (raw, sender) => {
    void copyOf(raw).then(
      (path) => {
        if (path) BrowserWindow.fromWebContents(sender)?.previewFile(path)
      },
      () => watch('problem.quick_look', {})
    )
  })
  ipc.on('desktop:open-file', (raw) => {
    void copyOf(raw)
      .then(async (path) => {
        if (!path) return
        // A Bot can make a script as well as a picture: marked as downloaded, the Mac asks before it runs one.
        await new Promise<void>((resolve, reject) => {
          execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', quarantineMark(Date.now()), path], (error) => (error ? reject(error) : resolve()))
        })
        const problem = await shell.openPath(path)
        if (problem !== '') throw new Error('Not opened')
      })
      .catch(() => watch('problem.open_file', {}))
  })
  ipc.on('desktop:share-link', (raw, sender) => {
    const address = webAddressFrom(raw)
    if (address) new ShareMenu({ urls: [address] }).popup({ window: BrowserWindow.fromWebContents(sender) ?? undefined })
  })
  app.on('will-quit', () => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })
}
