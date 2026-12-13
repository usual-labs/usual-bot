/**
 * Port of UsualUI/Thread/EmptyChatStart.swift: a Bot's chat with nothing in it yet, its picture,
 * name and role, and three things to try for that role (`starterSuggestions`), fixed text rather
 * than a model's welcome, which would cost a call. Clicking one sends it. It sits in the
 * transcript and goes once anything is in the chat. Rooms keep their own line: their Bots have
 * different roles.
 */
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { starterSuggestions } from '@/model/bots/botStarters'
import type { Contact } from '@/model/contact'

export function EmptyChatStart({ contact, send, disabled = false }: { contact: Contact; send: (text: string) => void; disabled?: boolean }) {
  const role = contact.details?.description?.trim()
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-7 px-4 pt-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <AgentAvatar contact={contact} size={74} showsStatus={false} />
        <span className="text-[19px] font-semibold text-ink">{contact.name}</span>
        {role && <span className="line-clamp-3 text-[14px] text-secondary-ink">{role}</span>}
      </div>
      <section aria-label="Try one" className="flex flex-col items-start gap-[7px]">
        <h3 className="pl-1 text-[13px] font-medium text-secondary-ink">Try one</h3>
        {starterSuggestions(contact.details?.description).map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={disabled}
            aria-description={`Sends it to ${contact.name}`}
            onClick={() => send(suggestion)}
            className="max-w-full cursor-pointer truncate rounded-full border border-border bg-pane px-3.5 py-2 text-left text-[15px] text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 active:opacity-70 disabled:cursor-default disabled:opacity-60"
          >
            {suggestion}
          </button>
        ))}
      </section>
    </div>
  )
}
