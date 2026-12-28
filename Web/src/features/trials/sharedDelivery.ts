/**
 * Port of HermesKit/Stores/AppModel+Shared.swift's `deliverShared`: sends what the Share menu
 * addressed, with the app where it is. What can't go in two minutes waits in that chat's message box,
 * and one whose chat is gone asks for another, each with the app brought forward.
 */
import { toast } from 'sonner'
import { attachmentsFrom } from '@/features/composer/attachments'
import { putInChat } from '@/features/installed/SendToSheet'
import { contactPath } from '@/features/shell/routes'
import type { AppModel } from '@/model/AppModel'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { SharedItem } from '@/model/share/shared'
import { used } from '@/model/watch/used'
import { watch } from '@/model/watch/watch'
import type { DesktopIncoming } from '@shared/desktopTrials'

const waitMs = 120_000

export const notSentYet = 'What you shared couldn’t be sent yet, so it’s in the message box.'

export interface SharedParts {
  app: AppModel
  /** Asks which chat it goes to, saying why when it had one. */
  choose: (item: SharedItem, problem?: string) => void
  /** Shows the main window at an address of the page's. */
  open: (path: string) => void
}

/** `here` is where the page is, to come forward without going anywhere. */
export async function deliverShared({ text, files, to }: DesktopIncoming, { app, choose, open }: SharedParts, here: string, limitMs = waitMs) {
  used('share')
  const item: SharedItem = { text, files: files.map(({ name, data }) => new File([data as BlobPart], name)) }
  const ask = (problem?: string) => {
    choose(item, problem)
    open(here)
  }
  if (!to) return ask()
  const gateway = app.active
  const contact = gateway?.id === to.gateway ? gateway.contact(gateway.currentId(to.chat)) : null
  if (!gateway || !contact) return ask(`${to.name} isn’t on this gateway, so it wasn’t sent. Pick a chat for it.`)
  if (await sends(gateway, contact, item, Date.now() + limitMs)) return watch('share.went', { sent: true })
  watch('share.went', { sent: false })
  await putInChat(gateway, contact, item)
  toast(notSentYet, { duration: 8000 })
  open(contactPath(gateway.id, contact.id))
}

/** Sends `item` once its chat can take it, as the message box would. `false` when it didn't go by `deadline`. */
async function sends(gateway: GatewayModel, contact: Contact, item: SharedItem, deadline: number): Promise<boolean> {
  const files = await attachmentsFrom(item.files)
  do {
    if (contact.kind !== 'agent') {
      const room = gateway.room(contact.id)
      // Rooms take text only here, as the Share menu says.
      if (files.length > 0 || !room) return false
      if (room.canSend) return room.post(item.text)
    } else {
      const thread = gateway.thread(contact)
      if (thread.needsOpening) gateway.openThread(contact)
      const isRunning = thread.state.isRunning
      if (files.length > 0) {
        if (isRunning ? thread.takesAttachments : thread.canSendAttachments) return thread.sendWithAttachments(item.text, files)
      } else if (thread.canHold || (thread.canSend && (isRunning || !thread.questionTheBoxAnswers))) {
        // Text during a reply waits in the queue: it mustn't steer the reply, or answer a question.
        if (thread.canQueue) thread.enqueue(item.text)
        else thread.send(item.text)
        return true
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  } while (Date.now() < deadline)
  return false
}
