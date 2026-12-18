/**
 * Port of UsualUI/Profile/EarlierChatsSection.swift: the profile's New Chat, and the chats this
 * browser saw end, each opening read-only. Bot Chats only: a room has no chat of its own to start
 * over. Under the chat's own section (`ChatModelSection`), above the page rows, as on the Mac.
 */
import { SquarePen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { registerProfileSection } from '@/features/profile/extensions'
import { useShell } from '@/features/shell/ShellContext'
import { askNewChat, showEarlierChat } from '@/features/thread/NewChat'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { earlierChatTitle } from '@/model/chat/earlierChat'
import { freshChats, newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'

function EarlierChatsSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const keeps = useModel(chatKeeps(gateway))
  useModel(freshChats(gateway))
  const earlier = keeps.earlier(contact.id)
  const offered = thread && offersNewChat(contact, thread) ? thread : null
  if (!offered && earlier.length === 0) return null
  const reason = offered ? newChatUnavailable(gateway, offered, contact.name) : null
  return (
    <ProfileSection
      title={earlier.length ? 'Earlier Chats' : undefined}
      footer={reason ?? (offered ? 'A new chat starts without what was said. Earlier chats stay readable here.' : undefined)}
    >
      {offered && (
        <Button
          type="button"
          variant="ghost"
          className="h-11 justify-start gap-2.5 rounded-none px-3.5 font-normal"
          disabled={reason !== null}
          aria-description={reason ?? 'Starts over without the earlier conversation'}
          onClick={() => askNewChat(shell, gateway, contact, offered)}
        >
          <SquarePen aria-hidden="true" className="size-4" />
          New Chat…
        </Button>
      )}
      {earlier.map((chat) => (
        <button
          key={chat.id}
          type="button"
          aria-description="Opens it read-only"
          onClick={() => showEarlierChat(shell, gateway, contact, chat)}
          className="flex min-h-11 cursor-pointer flex-col items-start gap-0.5 px-3.5 py-2.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span className="text-[14px] text-ink">{earlierChatTitle(chat)}</span>
          {chat.preview?.trim() && <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{chat.preview}</span>}
        </button>
      ))}
    </ProfileSection>
  )
}

registerProfileSection({ id: 'earlier-chats', render: ({ gateway, contact }) => <EarlierChatsSection gateway={gateway} contact={contact} /> })
