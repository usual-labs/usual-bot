/** Which chat's list of what's running is open on the Mac: its header's button opens it, and so does what Settings › Labs shows of a Bot's status. */
import { Observable } from '@/model/observable'

class RunningList extends Observable {
  chat: string | null = null

  show(chat: string | null) {
    if (this.chat === chat) return
    this.chat = chat
    this.changed()
  }
}

export const runningList = new RunningList()
