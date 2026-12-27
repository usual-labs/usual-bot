import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { isOwn } from './policy.js'

/** `ipcMain`, heard only from the app's own page: a frame inside it, or a page it wandered to, says nothing. */
export class PageIPC {
  constructor(private readonly origin: string) {}

  private isOurs(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    return isOwn(event.senderFrame?.url ?? '', this.origin)
  }

  on(channel: string, handler: (value: unknown, sender: Electron.WebContents) => void) {
    ipcMain.on(channel, (event, value: unknown) => {
      if (this.isOurs(event)) handler(value, event.sender)
    })
  }

  /** For a page that asks as it starts, before it draws anything (`sendSync`): the answer has to be ready. */
  answerNow<T>(channel: string, refused: T, answer: () => T) {
    ipcMain.on(channel, (event) => {
      event.returnValue = this.isOurs(event) ? answer() : refused
    })
  }

  /** `refused` is the answer for a page that isn't the app's. */
  handle<T>(channel: string, refused: T, handler: (value: unknown, sender: Electron.WebContents) => T | Promise<T>) {
    ipcMain.handle(channel, (event, value: unknown) => (this.isOurs(event) ? handler(value, event.sender) : refused))
  }
}
