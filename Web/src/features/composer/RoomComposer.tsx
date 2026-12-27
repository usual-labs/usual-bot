/**
 * The message box half of UsualUI/Room/RoomPane.swift: a room's box, with `@` suggesting its
 * members and `/` their skills (`RoomSkills`), the plan-limit strip of the fullest member above it,
 * and Stop asking everyone to stop. Rooms take files where the gateway does (`takesFiles`), and
 * have no queue or call.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { approvalPlaceholder } from '@/features/composer/approvalKeys'
import { ChatDropZone } from '@/features/composer/ChatDropZone'
import { useComposerState } from '@/features/composer/composerState'
import { BarSlot } from '@/features/composer/ComposerBars'
import { ConnectionNotice } from '@/features/composer/ConnectionNotice'
import { MessageBox } from '@/features/composer/MessageBox'
import { ReplyToWords } from '@/features/composer/ReplyToWords'
import { roomSkillCommands, type Mention } from '@/features/composer/slash'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { RoomPlanLimitNotice } from '@/features/usage/PlanLimits'
import { type Contact, profileOf } from '@/model/contact'
import type { DraftEntry } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useDraft, useGateway, useRoom } from '@/model/react'
import { maxRoomFileBytes, sendWithFiles, takesFiles } from '@/model/rooms/roomFiles'
import type { RoomThread } from '@/model/rooms/RoomThread'
import type { SkillList } from '@/model/skills/SkillList'

export function RoomComposer({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const gateway = useGateway(gatewayId)
  const room = useRoom(contactId)
  const draft = useDraft(contactId)
  const contact = gateway?.contact(contactId) ?? null
  if (!gateway || !room || !draft || !contact || room.phase !== 'ready') return null
  return <RoomBox gateway={gateway} room={room} draft={draft} contact={contact} />
}

/** Re-renders as any of `lists` changes. */
function useLists(lists: readonly SkillList[]) {
  const key = lists.map((list) => list.profile).join('\n')
  // Same profiles, same lists: the profile keeps one per Bot.
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = lists.map((list) => list.subscribe(listener))
      return () => stops.forEach((stop) => stop())
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  )
  useSyncExternalStore(subscribe, () => lists.map((list) => list.snapshot()).join(','))
}

function RoomBox({ gateway, room, draft, contact }: { gateway: GatewayModel; room: RoomThread; draft: DraftEntry; contact: Contact }) {
  const shell = useShell()
  const composer = useComposerState(gateway.id, contact.id)
  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const features = profileFeatures(gateway)
  const lists = members.map((member) => ({ member, list: features.skills(member) }))
  useLists(lists.map(({ list }) => list))
  const working = room.working.size > 0

  // Replies use up some of the subscription: read its limits again once they end.
  const wasWorking = useRef(working)
  useEffect(() => {
    if (wasWorking.current && !working && gateway.linkState.kind === 'online') void features.planLimits.refresh(members)
    wasWorking.current = working
    // Only as the room goes quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working])

  /** A member's Bot on this gateway, from its room member ID. */
  const contactOf = (memberId: string): Contact | null => {
    const profile = room.state.member(memberId)?.profile
    return profile === undefined ? null : (members.find((member) => profileOf(member) === profile) ?? null)
  }
  const mentions: Mention[] = room.state.members.map((member) => {
    const bot = contactOf(member.id)
    return { id: member.handle, name: bot?.name ?? room.state.name(member.id), contact: bot }
  })

  useShortcut('stopReply', () => room.stop(), working)

  const approval = room.approvals[0]
  const placeholder = approval ? approvalPlaceholder : (room.settings?.routing ?? 'everyone') === 'everyone' ? 'Ask everyone, or @ one Bot' : 'Ask the room, or @ one Bot'
  const online = gateway.linkState.kind === 'online'
  const cantSend = room.canSend
    ? null
    : gateway.isDemo
      ? 'Rooms in the demo don’t take messages. Connect your own gateway to talk to a room.'
      : !online
        ? `${contact.name} is reconnecting. What you wrote stays here; send it once it’s back.`
        : room.driverRunning
          ? 'The room is still loading. What you wrote stays here.'
          : 'The gateway’s room service isn’t running, so Bots won’t answer. What you wrote stays here.'

  const attaches = takesFiles(room)
  return (
    <>
      {attaches && <ChatDropZone enabled limit={maxRoomFileBytes} onDrop={(intake) => composer.take(intake)} />}
      {/* A room's rows say whose they are; words from elsewhere aren't a reply to anyone. */}
      <ReplyToWords composer={composer} drafts={gateway.drafts} author={null} />
      {/* Stacked on a phone too, as RoomPane.swift keeps them: a room has only these two. */}
      <BarSlot>
        <ConnectionNotice state={gateway.linkState} subject={contact.name} asOf={null} onRetry={() => gateway.reconnect()} />
      </BarSlot>
      <BarSlot>
        <RoomPlanLimitNotice gateway={gateway} members={members} />
      </BarSlot>
      <MessageBox
        conversation={contact.id}
        gatewayId={gateway.id}
        text={draft.text}
        onText={(text) => draft.setText(text)}
        placeholder={placeholder}
        isRunning={working}
        canSend={room.canSend}
        cantSend={cantSend}
        stopLabel={`Stop everyone in ${contact.name}`}
        accent={null}
        attaching={
          attaches
            ? {
                attachments: composer.attachments,
                add: (files) => composer.addAttachments(files),
                take: (intake) => composer.take(intake),
                notice: composer.notice,
                clearNotice: () => composer.setNotice(null),
                fileLimit: maxRoomFileBytes,
                remove: (attachment) => composer.removeAttachment(attachment.id),
                update: (attachment) => composer.replaceAttachment(attachment),
                canSend: room.canSend,
                isUploading: room.pending.some((message) => (message.files?.length ?? 0) > 0),
                send: (text, files) => sendWithFiles(room, text, files),
                sent: (files) => composer.sent(files)
              }
            : null
        }
        mentions={mentions}
        quotes={draft.quotes}
        onQuotes={(quotes) => draft.setQuotes(quotes)}
        // A call is with one Bot, so a room has none; dictation uses the gateway's own speech-to-text.
        transcriptionContactId={null}
        inCall={shell.calling !== null}
        commands={{
          list: roomSkillCommands(lists.map(({ member, list }) => ({ member, skills: list.skills }))),
          // The members' skills, read again each time the menu opens.
          load: () => lists.forEach(({ list }) => void list.refresh())
        }}
        // A message that didn't send comes back here.
        prefill={{ text: room.unsent, take: () => (room.unsent = null), ahead: true }}
        send={(text) => room.send(text)}
        stop={() => room.stop()}
        focusRequests={composer.focusRequests}
        phone={shell.isPhone}
        // A room's command is allowed once or not at all.
        approvalKeys={approval ? { choices: ['once', 'deny'], answer: (choice) => room.answer(approval, choice) } : null}
      />
    </>
  )
}
