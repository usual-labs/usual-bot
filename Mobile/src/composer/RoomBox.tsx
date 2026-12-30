/** A room's message box: `@` names its members, and `/` their skills. It has no queue, call or voice notes, which are with one Bot. */
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useComposerState } from '@/features/composer/composerState'
import { roomCantSend, roomPlaceholder } from '@/features/composer/placeholder'
import { type Mention, roomSkillCommands } from '@/features/composer/slash'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { filesProblem, maxRoomFileBytes, maxRoomMessageBytes, sendWithFiles, takesFiles } from '@/model/rooms/roomFiles'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { useLabs } from '@/model/settings/labs'
import { usePlace } from '../chat/place'
import { useTheme } from '../theme'
import { ConnectionBar, PlanLimitBar, useRoomLimit } from './bars/Notices'
import { useUnreachable } from './bars/useUnreachable'
import { Box } from './Box'
import { draftText } from './boxText'

export function RoomBox({ onSent }: { onSent: (closesKeyboard: boolean) => void }) {
  const { gateway, contact, room } = usePlace()
  if (!room || room.phase !== 'ready') return null
  return <Ready gateway={gateway} contact={contact} room={room} onSent={onSent} />
}

/** The members' switched-on skills, as their lists change. */
function useRoomSkills(gateway: GatewayModel, members: Contact[]) {
  const features = profileFeatures(gateway)
  const who = members.map(({ id }) => id).join('\n')
  // A Bot's list is the same one each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lists = useMemo(() => members.map((member) => ({ member, list: features.skills(member) })), [features, who])
  const [version, again] = useState(0)
  useEffect(() => {
    const stops = lists.map(({ list }) => list.subscribe(() => again((count) => count + 1)))
    return () => stops.forEach((stop) => stop())
  }, [lists])
  return useMemo(
    () => ({ list: roomSkillCommands(lists.map(({ member, list }) => ({ member, skills: list.skills }))), load: () => lists.forEach(({ list }) => void list.refresh()) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lists, version]
  )
}

function Ready({ gateway, contact, room, onSent }: { gateway: GatewayModel; contact: Contact; room: RoomThread; onSent: (closesKeyboard: boolean) => void }) {
  const theme = useTheme()
  const { id, name } = contact
  const composer = useComposerState(gateway.id, id)
  const draft = useModel(gateway.drafts.entry(id))
  const members = contact.memberIds.flatMap((member) => gateway.contact(member) ?? [])
  const isWorking = room.working.size > 0
  const { clearBox } = useLabs()
  const isUnreachable = useUnreachable(gateway.linkState)
  const limit = useRoomLimit(gateway, members, isWorking)
  const commands = useRoomSkills(gateway, members)
  const mentions = room.state.members.map((member): Mention => {
    const bot = member.profile === undefined ? null : (members.find((other) => profileOf(other) === member.profile) ?? null)
    return { id: member.handle, name: bot?.name ?? room.state.name(member.id), contact: bot }
  })
  return (
    <>
      {!clearBox && (isUnreachable || limit) && (
        <View style={styles.bars}>
          {isUnreachable && <ConnectionBar gateway={gateway} subject={name} asOf={null} />}
          {limit && <PlanLimitBar {...limit} />}
        </View>
      )}
      <Box
        gateway={gateway}
        chat={id}
        profile={null}
        words={draftText(id, draft)}
        quotes={draft.quotes}
        setQuotes={(quotes) => draft.setQuotes(quotes)}
        placeholder={roomPlaceholder(room)}
        accent={theme.ink}
        isRunning={isWorking}
        canSend={room.canSend}
        cantSend={roomCantSend(room, name, gateway)}
        stopLabel={`Stop everyone in ${name}`}
        stop={() => room.stop()}
        send={(words) => room.send(words)}
        queue={null}
        files={takesFiles(room) ? { canSend: room.canSend, isUploading: room.pending.some((message) => (message.files?.length ?? 0) > 0), takesVoiceNotes: false, fileLimit: maxRoomFileBytes, messageLimit: maxRoomMessageBytes, problem: filesProblem, send: (words, files) => sendWithFiles(room, words, files) } : null}
        commands={commands}
        mentions={mentions}
        // A message that didn't send comes back here.
        prefill={{ text: room.unsent, take: () => (room.unsent = null), ahead: true }}
        focusRequests={composer.focusRequests}
        onSent={onSent}
      />
    </>
  )
}

const styles = StyleSheet.create({ bars: { gap: 6, marginHorizontal: 12, marginBottom: 6 } })
