/**
 * What a Bot did in a chat that isn't on screen, inside a popup (`components/ui/sonner.tsx`): the Bot's picture,
 * amber-dotted when it needs you, and its words. All of it opens the chat.
 */
import { X } from 'lucide-react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import { type AlertWords, bodyLine } from '@/model/notifications/alerts'
import { useLabs } from '@/model/settings/labs'

export function ChatPopup({ contact, members, words, needsYou, onOpen, onClose }: { contact: Contact; members: Contact[]; words: AlertWords; needsYou: boolean; onOpen: () => void; onClose: () => void }) {
  const isPill = useLabs().popupLook === 'pill'
  const action = needsYou ? 'Answer' : 'Open'
  const body = bodyLine(words)
  return (
    <>
      <button type="button" aria-label={`${action} ${contact.name}`} onClick={onOpen} className="hover-fill absolute inset-0 rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <div className={cn('chat-popup pointer-events-none relative flex items-center', isPill ? 'gap-2' : 'gap-3')}>
        <ContactAvatar contact={{ ...contact, activity: needsYou ? 'needsYou' : 'idle' }} members={members} size={isPill ? 26 : 40} />
        {isPill ? (
          <p className="min-w-0 flex-1 truncate font-normal">
            <span className="font-medium">{words.title}</span> {body}
          </p>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="truncate">{words.title}</p>
            <p className="line-clamp-2 font-normal text-secondary-ink">{body}</p>
          </div>
        )}
        {(isPill || needsYou) && (
          <span aria-hidden="true" className={cn('flex shrink-0 items-center rounded-full px-3 font-medium', isPill ? 'h-[26px] bg-current/15' : 'h-[30px] bg-primary text-primary-foreground')}>
            {action}
          </span>
        )}
      </div>
      <button type="button" aria-label="Close" onClick={onClose} className="popup-close">
        <X className="size-3" aria-hidden="true" />
      </button>
    </>
  )
}
