/** The files waiting in a chat's message box, per chat, until they're sent or taken off. */
import type { Attachment } from '@/model/chat/attachment'
import { Observable } from '@/model/observable'

/** `uri` is where the phone has it, for showing it before it goes. */
export interface PhoneAttachment extends Attachment {
  uri: string
}

class Attached extends Observable {
  private readonly byChat = new Map<string, PhoneAttachment[]>()

  of(chat: string): readonly PhoneAttachment[] {
    return this.byChat.get(chat) ?? none
  }

  add(chat: string, files: readonly PhoneAttachment[]) {
    if (files.length === 0) return
    this.byChat.set(chat, [...this.of(chat), ...files])
    this.changed()
  }

  remove(chat: string, ids: ReadonlySet<string>) {
    this.byChat.set(
      chat,
      this.of(chat).filter((file) => !ids.has(file.id))
    )
    this.changed()
  }
}

const none: readonly PhoneAttachment[] = []
export const attached = new Attached()
