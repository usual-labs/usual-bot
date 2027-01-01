/**
 * Who's in the room and which model each answers with, who answers a message that names nobody, the room's
 * purpose and notes, and Room Settings, Change Members…, Rename Room… and Delete Room…. Members answer with
 * their Bot's default model; it changes from the Bot's own chat (Make Default), which a member's row opens.
 *
 * The shell shows it as a tab of the side pane on a wide page (⌘I or the room's name)
 * and as a page of its own on a phone, with the close or back button already drawn.
 */
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentAvatar, RoomAvatar } from '@/components/avatar/AgentAvatar'
import { ChatAlertsSection } from '@/features/notifications/ChatAlertsControls'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { memberColor, memberColorClass, memberColorStyle } from '@/features/rooms/memberColor'
import { modelLine } from '@/features/rooms/memberModel'
import { askRoomEdit } from '@/features/rooms/RoomEditing'
import { RoomMembersSheet } from '@/features/rooms/RoomMembersSheet'
import { RoomSettingsSheet } from '@/features/rooms/WhoAnswers'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useGateway, useRoom } from '@/model/react'
import { roomContactId } from '@/model/rooms/room'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { roomEditingUnavailable, saveRoomSettings, updateRoomMembers } from '@/model/rooms/roomEditing'
import { editsMembers, membersLocked, offers } from '@/model/rooms/roomMembers'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { type LeadChoice, routingExplanation, whoAnswers } from '@/model/rooms/whoAnswers'
import { cn } from '@/lib/utils'

export function RoomInfoPanel({ gatewayId, roomId }: { gatewayId: string; roomId: string }) {
  const gateway = useGateway(gatewayId)
  const contactId = roomContactId(roomId)
  const room = useModel(useRoom(contactId))
  const contact = gateway?.contact(contactId) ?? null
  if (!gateway || !contact || !room) return null
  return <Panel gateway={gateway} room={room} contact={contact} />
}

function Panel({ gateway, room, contact }: { gateway: GatewayModel; room: RoomThread; contact: Contact }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const [settingsShown, setSettingsShown] = useState(false)
  const [membersShown, setMembersShown] = useState(false)
  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const unavailable = roomEditingUnavailable(gateway)
  const settings = room.settings
  const planLimits = useModel(profileFeatures(gateway).planLimits)
  /** Every Bot on this gateway, hidden ones included, for Change Members. */
  const everyone = [...gateway.contacts, ...gateway.hiddenBots].filter((item) => item.kind === 'agent')
  /** The Bots Change Members lists: those the gateway would seat, and the members, which can be taken out. */
  const seatable = everyone.filter((agent) => offers(room, profileOf(agent)))
  const hidden = new Set(gateway.hiddenBots.map((bot) => bot.id))

  // What each member runs on, for a Bot whose profile names no model.
  const memberKey = members.map((member) => member.id).join('\n')
  useEffect(() => {
    if (!gateway.isDemo && gateway.linkState.kind === 'online') void planLimits.refresh(members)
    // As the members change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey])

  // No polling of its own: the room's conversation beside or under it (RoomPane) keeps it read.

  /** A member's Bot on this gateway, from its room member ID. */
  const contactOf = (memberId: string): Contact | undefined => {
    const profile = room.state.member(memberId)?.profile
    return profile === undefined ? undefined : members.find((member) => profileOf(member) === profile)
  }
  /** A member's name: its Bot's sidebar name where it's on this gateway. */
  const nameOf = (memberId: string) => contactOf(memberId)?.name ?? room.state.name(memberId)
  const lead = room.leadId
  const leadChoices: LeadChoice[] = room.state.members.map((member) => ({ id: member.id, name: nameOf(member.id) }))
  const isLead = (member: Contact) => lead !== null && contactOf(lead)?.id === member.id
  const removed = () => navigation.closeChat()

  return (
    <div className={cn('flex flex-col gap-5 px-4 pb-8', shell.isPhone ? 'pt-2' : 'pt-7')}>
      <div className="flex flex-col items-center gap-1.5 text-center">
        <RoomAvatar members={members} size={72} />
        <h2 className="text-[22px] font-semibold break-words text-ink">{contact.name}</h2>
        <p className="text-[13px] text-secondary-ink">{members.length === 1 ? '1 Bot' : `${members.length} Bots`}</p>
        {settings?.purpose && (
          <p className="pt-1 text-[13px] break-words text-ink" aria-label={`Purpose: ${settings.purpose}`}>
            {settings.purpose}
          </p>
        )}
      </div>

      <ul aria-label="Members" className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
        {members.map((member) => {
          const label = (
            <>
              <AgentAvatar contact={{ ...member, activity: 'idle' }} size={36} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  {/* In the colour its messages are headed with. */}
                  <span className={cn('truncate text-[13px] font-medium', memberColorClass)} style={memberColorStyle(memberColor(member))}>
                    {member.name}
                  </span>
                  {isLead(member) && <span className="shrink-0 rounded-full bg-selection px-1.5 py-0.5 text-[12px] font-medium text-secondary-ink">Lead</span>}
                </span>
                <span className="truncate text-[12px] text-secondary-ink">{modelLine(member, planLimits.plans.get(profileOf(member)))}</span>
              </span>
            </>
          )
          return (
            <li key={member.id}>
              {/* A hidden Bot's chat has nowhere to open. */}
              {hidden.has(member.id) ? (
                <span className="flex items-center gap-3 px-3.5 py-2.5">{label}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => navigation.openContact(member.id)}
                  aria-description={`Opens ${member.name}’s chat`}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  {label}
                  <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink" />
                </button>
              )}
            </li>
          )
        })}
      </ul>

      <p className="-mt-3.5 px-1 text-[12px] leading-snug text-secondary-ink">
        Each Bot answers here with its default model. To change one, open its chat from this list and choose Make Default in its model menu.
      </p>

      <ChatAlertsSection gateway={gateway} contact={contact} />

      {settings && room.routingModes.length > 0 ? (
        <section aria-label="Who answers" className="flex flex-col gap-1 rounded-xl border border-border bg-surface px-3.5 py-2.5">
          <h3 className="text-[12px] font-medium text-secondary-ink">Who answers</h3>
          <p className="text-[13px] font-medium text-ink">{whoAnswers(settings, lead === null ? null : nameOf(lead))}</p>
          <p className="text-[12px] leading-snug text-secondary-ink">{routingExplanation(settings.routing)}</p>
          {settings.notes && (
            <>
              <hr className="my-1.5 border-border" />
              <h3 className="text-[12px] font-medium text-secondary-ink">Notes</h3>
              <p className="line-clamp-6 text-[13px] break-words whitespace-pre-wrap text-ink">{settings.notes}</p>
            </>
          )}
        </section>
      ) : (
        room.phase === 'ready' && (
          <p className="px-1 text-[12px] leading-snug text-secondary-ink">
            Every Bot answers a message without an @mention. Choosing a lead, or letting the room pick, needs Hermes 0.23 or later on the gateway.
          </p>
        )
      )}

      <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
        {settings && <Action title="Room Settings" disabled={unavailable !== null} onClick={() => setSettingsShown(true)} />}
        {/* Hermes after 0.23.6; before it, a room's Bots are the ones it was made with. */}
        {editsMembers(room) && everyone.length > 0 && <Action title="Change Members" disabled={unavailable !== null} onClick={() => setMembersShown(true)} />}
        <Action title="Rename Room" disabled={unavailable !== null} onClick={() => askRoomEdit({ kind: 'rename', gateway, contact })} />
        <Action title="Delete Room" destructive disabled={unavailable !== null} onClick={() => askRoomEdit({ kind: 'delete', gateway, contact, removed })} />
      </div>
      {unavailable && <p className="-mt-3.5 px-1 text-[12px] leading-snug text-secondary-ink">{unavailable}</p>}

      {settingsShown && settings && (
        <RoomSettingsSheet
          current={settings}
          modes={room.routingModes}
          members={leadChoices}
          unavailable={unavailable}
          save={(changed) => saveRoomSettings(gateway, contact, changed)}
          close={() => setSettingsShown(false)}
        />
      )}
      {membersShown && (
        <RoomMembersSheet
          agents={seatable}
          current={members.map((member) => member.id)}
          others={Math.max(room.state.members.length - members.length, 0)}
          lead={lead === null ? null : (contactOf(lead)?.id ?? null)}
          locked={unavailable ?? membersLocked(room)}
          save={(agents) => updateRoomMembers(gateway, contact, agents)}
          close={() => setMembersShown(false)}
        />
      )}
    </div>
  )
}

/** A list row's button: borderless, so its role colours Delete. */
function Action({ title, onClick, disabled, destructive = false }: { title: string; onClick: () => void; disabled: boolean; destructive?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex min-h-11 w-full items-center px-3.5 text-left text-[13px] outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset disabled:opacity-50',
        destructive ? 'text-danger' : 'text-ink'
      )}
    >
      {title}
    </button>
  )
}
