/**
 * Port of UsualUI/Share/SharedItemSheet.swift, and the iPhone's New Message quick action: the Bots
 * and rooms in the sidebar's order, to pick who what you shared goes to, or who to write to.
 * Picking one opens that chat with the text and files in its message box, for you to read and send.
 */
import { File as FileIcon, Search } from 'lucide-react'
import { useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { useDismissal } from '@/components/dismissal'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { attachmentsFrom } from '@/features/composer/attachments'
import { composerState } from '@/features/composer/composerState'
import { contactMatches } from '@/features/sidebar/chatOrder'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { contactRole } from '@/model/sidebar/botRole'
import { type SharedItem, shareRefusal } from '@/model/share/shared'

/** Puts `item` in `contact`'s message box, after any draft there, and asks the box for focus. */
export async function putInChat(gateway: GatewayModel, contact: Contact, item: SharedItem | null) {
  const composer = composerState(gateway.id, contact.id)
  if (item?.text) {
    gateway.drafts.append(contact.id, item.text)
  }
  if (item?.files.length) composer.addAttachments(await attachmentsFrom(item.files))
  composer.requestFocus()
}

export function SendToSheet({
  gateway,
  item,
  why = null,
  open,
  close
}: {
  gateway: GatewayModel
  item: SharedItem | null
  /** Why it isn't in the chat it was for. */
  why?: string | null
  open: (id: string) => void
  close: () => void
}) {
  const { dialog, content } = useDismissal(close)
  useModel(gateway)
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState<string | null>(why)
  const contacts = gateway.orderedContacts.filter((contact) => !query.trim() || contactMatches(contact, query))
  const pick = (contact: Contact) => {
    const refusal = shareRefusal(item, contact)
    setProblem(refusal)
    if (refusal) return
    void putInChat(gateway, contact, item).then(() => {
      close()
      open(contact.id)
    })
  }
  return (
    <Dialog {...dialog}>
      <DialogContent {...content} className="flex max-h-[min(600px,calc(100%-48px))] flex-col bg-floating shadow-float sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{item ? 'Send to' : 'New message'}</DialogTitle>
          <DialogDescription>{item ? 'It goes into the chat’s message box, for you to read and send.' : 'Choose who to write to.'}</DialogDescription>
        </DialogHeader>
        {item && <SharedSummary item={item} />}
        {problem && (
          <p role="alert" className="text-[13px] text-danger">
            {problem}
          </p>
        )}
        <label className="flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 text-[14px] focus-within:ring-[3px] focus-within:ring-ring/50">
          <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search Bots and rooms"
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-secondary-ink"
          />
        </label>
        <ul className="thin-scroll -mx-2 flex min-h-0 flex-col overflow-y-auto px-2">
          {contacts.map((contact) => (
            <li key={contact.id}>
              <button
                type="button"
                onClick={() => pick(contact)}
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <ContactAvatar contact={{ ...contact, activity: 'idle' }} members={contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])} size={32} showsStatus={false} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[14px] text-ink">{contact.name}</span>
                  {contactRole(contact) && <span className="truncate text-[12px] text-secondary-ink">{contactRole(contact)}</span>}
                </span>
              </button>
            </li>
          ))}
          {!contacts.length && <li className="px-2 py-6 text-center text-[13px] text-secondary-ink">{query.trim() ? `Nothing matches “${query.trim()}”` : 'No Bots or rooms yet.'}</li>}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What was shared: the start of its text and each file's name. */
function SharedSummary({ item }: { item: SharedItem }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2 text-[13px]">
      {item.text && <p className="line-clamp-3 break-words whitespace-pre-line text-ink">{item.text}</p>}
      {item.files.map((file, index) => (
        <p key={index} className="flex items-center gap-1.5 text-secondary-ink">
          <FileIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{file.name}</span>
        </p>
      ))}
    </div>
  )
}
