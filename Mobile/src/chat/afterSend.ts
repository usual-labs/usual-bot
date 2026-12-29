/**
 * What the chat does once you've sent something: your message comes in, the chat goes to it, and only
 * then does the keyboard close, taking the chat down with it. Each of these moves the chat. At the
 * same time they fight, and it jumps: the list's own way to send (`scrollMessageToEnd`) does them at once.
 */
import { Keyboard } from 'react-native'

/** For a message to be drawn and measured. What sends without adding one, like a command, waits this long. */
const drawnMs = 250
/** For the list to say it's there. It can be late to, and the keyboard shouldn't be. */
const thereMs = 600

const frame = () => new Promise<void>((next) => requestAnimationFrame(() => next()))

async function until(isSo: () => boolean, ms: number) {
  const late = Date.now() + ms
  do await frame()
  while (!isSo() && Date.now() < late)
}

export interface Sending {
  /** Your message is in the list, which knows its height. Before that it goes by a guess, too far or too short. */
  isDrawn: () => boolean
  /** Goes to the end, when you were further up. At the end already, the list follows by itself. */
  toEnd: (() => Promise<void> | undefined) | null
  closesKeyboard: boolean
}

export class AfterSend {
  private last = 0

  async sent({ isDrawn, toEnd, closesKeyboard }: Sending) {
    const mine = ++this.last
    await until(isDrawn, drawnMs)
    if (mine !== this.last) return
    let isThere = false
    void Promise.resolve(toEnd?.()).then(() => (isThere = true))
    await until(() => isThere, thereMs)
    // Sent again meanwhile: that one closes it.
    if (closesKeyboard && mine === this.last) Keyboard.dismiss()
  }
}
