/** The files waiting in a chat's message box, per chat, until they're sent or taken off. */
import { File, Paths } from 'expo-file-system'
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'
import { pastedFileName } from '@/model/chat/pastedText'
import { Observable } from '@/model/observable'

/** `uri` is where the phone has it, for showing it before it goes. */
export interface PhoneAttachment extends Attachment {
  uri: string
  /** Which one in the photo library it is, when it was ticked there. */
  asset?: string
}

export function attachment(uri: string, name: string): PhoneAttachment {
  // Expo's file is a `Blob` in all that sending one asks of it.
  return { id: uuid(), name, uri, data: new File(uri) as unknown as Blob }
}

/** Files given back to the box: they were this phone's when they went. */
export const onPhone = (files: readonly Attachment[]): PhoneAttachment[] => files.map((file) => ('uri' in file ? (file as PhoneAttachment) : { ...file, uri: (file.data as unknown as File).uri }))

/** Sound or words the app made, as a file to send. */
export function madeFile(name: string, content: Uint8Array | string, id = uuid()): PhoneAttachment {
  const file = new File(Paths.cache, `made-${id}-${name.replaceAll('/', '-')}`)
  file.write(content)
  return { ...attachment(file.uri, name), id }
}

export const pastedText = (text: string) => madeFile(pastedFileName(), text)

export const wordsIn = (file: PhoneAttachment) => new File(file.uri).textSync()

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

  /** Changed in the box: a paste you edited, a picture you drew on. */
  replace(chat: string, id: string, file: PhoneAttachment) {
    this.byChat.set(
      chat,
      this.of(chat).map((other) => (other.id === id ? { ...file, asset: other.asset } : other))
    )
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
