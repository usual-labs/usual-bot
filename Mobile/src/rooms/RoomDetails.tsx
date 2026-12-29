/** A room's details, from its name: who's in it and the model each answers with, who answers what names nobody, and its settings. */
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { memberColor } from '@/features/rooms/memberColor'
import { modelLine } from '@/features/rooms/memberModel'
import { seats } from '@/features/rooms/NewRoomDialog'
import { membersNote } from '@/features/rooms/RoomMembersSheet'
import { describeError } from '@/gateway/errors'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useRoom } from '@/model/react'
import { roomEditingUnavailable, saveRoomSettings, updateRoomMembers } from '@/model/rooms/roomEditing'
import { editsMembers, membersLocked, offers } from '@/model/rooms/roomMembers'
import { roomSettings, type RoomSettings, sameSettings, settingsProblem } from '@/model/rooms/roomSettings'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { type LeadChoice, resolvedLead, routingExplanation, whoAnswers } from '@/model/rooms/whoAnswers'
import { watch } from '@/model/watch/watch'
import { BotAvatar, ContactAvatar } from '../kit/Avatar'
import { Form } from '../kit/Form'
import { Menu } from '../kit/Menu'
import { openPage, useBar, usePages } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Row, TextRow } from '../kit/rows'
import { openChat } from '../navigation'
import { AlertsSection } from '../profile/AlertsSection'
import { MoreMark } from '../profile/BotProfile'
import { chatEntries } from '../profile/chatEntries'
import { inkOf, useTheme } from '../theme'
import { roomEntries } from './editRoom'
import { WhoAnswers } from './WhoAnswers'

export function openRoomDetails(gateway: GatewayModel, id: string) {
  openPage({ title: '', name: 'room', render: (close) => <RoomDetails gateway={gateway} id={id} close={close} /> })
}

function RoomDetails({ gateway, id, close }: { gateway: GatewayModel; id: string; close: () => void }) {
  useModel(gateway)
  const room = useModel(useRoom(id))
  const contact = gateway.contact(id)
  const isGone = !contact
  useEffect(() => {
    if (isGone) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it goes
  }, [isGone])
  return contact && room ? <Details gateway={gateway} contact={contact} room={room} /> : <PageScroll />
}

function Details({ gateway, contact, room }: { gateway: GatewayModel; contact: Contact; room: RoomThread }) {
  const theme = useTheme()
  const { push } = usePages()
  const planLimits = useModel(profileFeatures(gateway).planLimits)
  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const { settings } = room
  const unavailable = roomEditingUnavailable(gateway)
  const who = members.map((member) => member.id).join('\n')
  const isOnline = gateway.linkState.kind === 'online'
  // What each runs on, for a Bot whose profile names no model.
  useEffect(() => {
    if (isOnline && !gateway.isDemo) void planLimits.refresh(members)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planLimits, isOnline, who])

  const more = chatEntries(gateway, contact, null)
  useBar({
    headerRight:
      more.length === 0
        ? undefined
        : () => (
            <Menu entries={more} label={`More about ${contact.name}`}>
              <MoreMark />
            </Menu>
          )
  })

  const everyone = [...gateway.contacts, ...gateway.hiddenBots].filter((other) => other.kind === 'agent')
  const hidden = new Set(gateway.hiddenBots.map((bot) => bot.id))
  /** A member's Bot on this gateway, by its ID in the room. */
  const botOf = (memberId: string) => {
    const profile = room.state.member(memberId)?.profile
    return profile === undefined ? undefined : members.find((member) => profileOf(member) === profile)
  }
  const nameOf = (memberId: string) => botOf(memberId)?.name ?? room.state.name(memberId)
  const lead = room.leadId
  const leadBot = lead === null ? undefined : botOf(lead)
  const editSettings = () => {
    if (!settings) return
    const choices = room.state.members.map((member): LeadChoice => ({ id: member.id, name: nameOf(member.id) }))
    push({ title: 'Room Settings', name: 'room_settings', render: (back) => <Settings current={settings} room={room} members={choices} save={(changed) => saveRoomSettings(gateway, contact, changed)} close={back} /> })
  }
  const editMembers = () => push({ title: 'Change Members', name: 'room_members', render: (back) => <Members gateway={gateway} contact={contact} room={room} bots={everyone.filter((bot) => offers(room, profileOf(bot)))} current={members.map((member) => member.id)} lead={leadBot?.id ?? null} close={back} /> })
  return (
    <PageScroll>
      <View style={styles.top}>
        <ContactAvatar contact={{ ...contact, activity: 'idle' }} members={members} size={96} />
        <Text style={[styles.name, { color: theme.ink }]} accessibilityRole="header">
          {contact.name}
        </Text>
        <Text style={[styles.words, { color: theme.secondary }]}>{members.length === 1 ? '1 Bot' : `${members.length} Bots`}</Text>
        {settings?.purpose ? (
          <Text selectable style={[styles.words, { color: theme.ink }]} accessibilityLabel={`Purpose: ${settings.purpose}`}>
            {settings.purpose}
          </Text>
        ) : null}
      </View>
      <Group footer="Each Bot uses its default model. To change it, open its chat and choose Make Default.">
        {members.map((member) => (
          <Row
            key={member.id}
            label={member.name}
            labelColor={inkOf(memberColor(member), theme)}
            detail={modelLine(member, planLimits.plans.get(profileOf(member)))}
            leading={<BotAvatar contact={{ ...member, activity: 'idle' }} size={36} />}
            value={member.id === leadBot?.id ? 'Lead' : undefined}
            // A hidden Bot's chat has nowhere to open.
            opens={!hidden.has(member.id)}
            onPress={hidden.has(member.id) ? undefined : () => openChat(member.id, member.name)}
            hint={`Opens ${member.name}’s chat`}
          />
        ))}
      </Group>
      {settings && room.routingModes.length > 0 ? (
        <Group title="Who answers">
          <Row label={whoAnswers(settings, lead === null ? null : nameOf(lead))} detail={routingExplanation(settings.routing)} />
          {settings.notes ? <Row label="Notes" detail={settings.notes} detailLines={6} /> : null}
        </Group>
      ) : (
        room.phase === 'ready' && <Foot>Every Bot answers, unless you @mention one. Choosing who answers needs Hermes 0.23 or later.</Foot>
      )}
      <AlertsSection gateway={gateway} contact={contact} />
      <Group footer={unavailable ?? undefined}>
        {settings && <Row label="Room Settings" disabled={unavailable !== null} opens onPress={editSettings} />}
        {/* An older Hermes keeps the Bots a room was made with. */}
        {editsMembers(room) && everyone.length > 0 && <Row label="Change Members" disabled={unavailable !== null} opens onPress={editMembers} />}
        {roomEntries(gateway, contact).map((entry) => entry.kind === 'item' && <Row key={entry.label} label={entry.label} tone={entry.destructive ? 'danger' : 'ink'} disabled={entry.disabled} onPress={entry.onSelect} />)}
      </Group>
    </PageScroll>
  )
}

/** Hermes saves who answers, the purpose and the notes together. */
function Settings({ current, room, members, save, close }: { current: RoomSettings; room: RoomThread; members: LeadChoice[]; save: (settings: RoomSettings) => Promise<void>; close: () => void }) {
  const [draft, setDraft] = useState(current)
  const [lead, setLead] = useState(current.leadId)
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const changed = roomSettings({ purpose: draft.purpose.trim(), notes: draft.notes.trim(), routing: draft.routing, leadId: resolvedLead(lead, members) })
  const mistake = settingsProblem(changed)
  const submit = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await save(changed)
      watch('room.settings_saved', { routing: changed.routing })
      close()
    } catch (error) {
      setProblem(`The room’s settings weren’t saved. ${describeError(error)}`)
      setBusy(false)
    }
  }
  return (
    <Form action={{ title: 'Save', isEnabled: mistake === null && !sameSettings(changed, current), run: () => void submit() }} isBusy={isBusy} problem={problem ?? mistake}>
      {room.routingModes.length > 0 && <WhoAnswers modes={room.routingModes} members={members} routing={draft.routing} setRouting={(routing) => setDraft({ ...draft, routing })} lead={lead} setLead={setLead} />}
      <Group title="Purpose">
        <TextRow label="Purpose" isHidden value={draft.purpose} onChangeText={(purpose) => setDraft({ ...draft, purpose })} placeholder="What this room is for, in one line" autoCapitalize="sentences" autoCorrect />
      </Group>
      <Group title="Notes" footer="Facts every Bot should keep in mind. Each Bot gets the purpose and the notes with every message, starting with the next one.">
        <TextRow label="Notes" isHidden value={draft.notes} onChangeText={(notes) => setDraft({ ...draft, notes })} multiline autoCapitalize="sentences" autoCorrect />
      </Group>
    </Form>
  )
}

/** The room keeps its name, messages and files. Members on other gateways aren't listed; they stay, and count. */
function Members({ gateway, contact, room, bots, current, lead, close }: { gateway: GatewayModel; contact: Contact; room: RoomThread; bots: Contact[]; current: string[]; lead: string | null; close: () => void }) {
  useModel(gateway)
  useModel(room)
  const [picked, setPicked] = useState(current)
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const others = Math.max(room.state.members.length - current.length, 0)
  const seated = picked.length + others
  const locked = roomEditingUnavailable(gateway) ?? membersLocked(room)
  const hasChanged = picked.length !== current.length || picked.some((id) => !current.includes(id))
  const note = membersNote(seated)
  const submit = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await updateRoomMembers(gateway, contact, picked.flatMap((id) => bots.find((bot) => bot.id === id) ?? []))
      watch('room.members_saved', { bots: picked.length })
      close()
    } catch (error) {
      setProblem(`The members weren’t changed. ${describeError(error)}`)
      setBusy(false)
    }
  }
  const stays = others === 0 ? null : others === 1 ? '1 member not listed here stays in the room.' : `${others} members not listed here stay in the room.`
  const leads = lead === null ? null : 'The lead stays while it leads. To remove it, choose another lead in Room Settings first.'
  return (
    <Form action={{ title: 'Save', isEnabled: hasChanged && locked === null && seated >= seats.lowest && seated <= seats.most, run: () => void submit() }} isBusy={isBusy} problem={problem}>
      {locked && (
        <Group>
          <Note tone="ink">{locked}</Note>
        </Group>
      )}
      <Group title="Bots" footer={[note, stays, leads, 'Messages stay. A Bot that joins reads the recent conversation when it first answers.'].filter(Boolean).join('\n')}>
        {bots.map((bot) => {
          const isIn = picked.includes(bot.id)
          return (
            <Row
              key={bot.id}
              label={bot.name}
              value={bot.id === lead ? 'Lead' : undefined}
              leading={<BotAvatar contact={{ ...bot, activity: 'idle' }} size={34} />}
              isOn={isIn}
              disabled={isBusy || (isIn ? bot.id === lead : seated >= seats.most)}
              onPress={() => setPicked(isIn ? picked.filter((id) => id !== bot.id) : [...picked, bot.id])}
            />
          )
        })}
      </Group>
    </Form>
  )
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 6 },
  name: { fontSize: 25, lineHeight: 31, fontWeight: '700', textAlign: 'center' },
  words: { fontSize: 15, lineHeight: 20, textAlign: 'center' }
})
