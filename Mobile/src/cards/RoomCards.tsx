/** What a room waits on you for: a member's command, a reply that didn't finish, a discussion the gateway paused. */
import { View } from 'react-native'
import { pauseDetail, retryWording } from '@/features/thread/cards/RoomCards'
import { useModel } from '@/model/observable'
import { roomEditingUnavailable } from '@/model/rooms/roomEditing'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { usePlace } from '../chat/place'
import type { AuthorOf } from '../chat/rows'
import { Button } from '../Controls'
import { Approval } from './Approval'
import { Card, Side, Words } from './Card'

/** A reply that didn't finish comes first: it holds the room, and two cards with a way to carry on would be one too many. */
export function pausedIn(room: RoomThread) {
  return room.retries.length === 0 && room.approvals.length === 0 && !room.isBusy && room.pending.length === 0 ? room.pause : null
}

export function RoomCards({ authorOf }: { authorOf: AuthorOf }) {
  const { room, gateway } = usePlace()
  useModel(room)
  if (!room) return null
  const pause = pausedIn(room)
  const cannotChange = roomEditingUnavailable(gateway)
  return (
    <View>
      {room.approvals.map((approval) => (
        // A room's command is allowed once or not at all: its members' chats keep their own lists.
        <Approval key={approval.id} approval={{ ...approval.prompt, choices: ['once', 'deny'] }} name={authorOf(approval.memberId)?.name ?? approval.memberId} disabled={!gateway.linkState.isOnline && !gateway.isDemo} onAnswer={(choice) => room.answer(approval, choice)} />
      ))}
      {room.retries.map((task) => {
        const member = room.retryMember(task)
        const canRetry = !room.unretryable.has(task)
        const othersBusy = room.dismissStopsOthers(task) && (room.isBusy || room.pending.length > 0 || room.retries.length > 1)
        const { title, detail } = retryWording(member === null ? null : (authorOf(member)?.name ?? null), canRetry, othersBusy)
        return (
          <Card key={task} title={title} symbol="arrow.counterclockwise">
            <Words tone="secondary">{detail}</Words>
            <Side>
              {canRetry && <Button title="Try Again" fills prominent onPress={() => room.retry(task)} />}
              <Button title="Dismiss" fills prominent={!canRetry} onPress={() => room.dismiss(task)} />
            </Side>
          </Card>
        )
      })}
      {pause && (
        <Card title="The Bots paused" symbol="pause.circle" isCalm>
          <Words tone="secondary">{pauseDetail(pause.limit, room.continuesLeft(pause))}</Words>
          {cannotChange !== null && <Words>{cannotChange}</Words>}
          <Side>
            <Button title="Leave It" fills hint="Hides this. The Bots stay stopped." onPress={() => room.leavePaused(pause)} />
            <Button title="Continue" fills prominent disabled={!room.canSend || cannotChange !== null} hint="Lets the Bots keep discussing your last message" onPress={() => room.carryOn(pause)} />
          </Side>
        </Card>
      )}
    </View>
  )
}
