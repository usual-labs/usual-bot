/** Sending in a room from outside its screen. A room keeps nothing for later as a Bot's chat does: what doesn't go is in its message box. */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { sendWithFiles, takesFiles } from '@/model/rooms/roomFiles'
import type { AnswerOutcome } from '../answers'
import type { PhoneAttachment } from '../composer/attached'
import { until } from './until'

const inTheBox = 'It’s in the room’s message box.'

/** `handing`: the room is ready and takes it from here. */
export async function sendInRoom(gateway: GatewayModel, chat: string, words: string, files: readonly PhoneAttachment[], deadline: number, handing?: (room: RoomThread) => void): Promise<AnswerOutcome> {
  if (gateway.link?.status !== 'connecting') gateway.link?.check?.(true)
  const room = () => gateway.room(chat)
  await until(() => room()?.canSend === true || room()?.phase === 'failed' || (room()?.phase === 'ready' && !room()!.driverRunning), deadline)
  const ready = room()
  const back = (reason: string): AnswerOutcome => {
    if (words !== '') gateway.drafts.append(chat, words)
    gateway.drafts.save()
    return { kind: 'failed', reason: words === '' ? reason : `${reason} ${inTheBox}` }
  }
  if (!ready) return gateway.onlineLink ? { kind: 'failed', reason: 'That room isn’t on this gateway any more.' } : back('Usual Bot couldn’t reach your gateway.')
  if (ready.phase === 'failed') return back(ready.failure ?? 'The room didn’t open.')
  if (ready.phase === 'ready' && !ready.driverRunning) return back('The gateway’s room service isn’t running, so Bots won’t answer.')
  if (!ready.canSend) return back('Usual Bot couldn’t reach your gateway.')
  if (files.length > 0 && !takesFiles(ready)) return back('Rooms on this gateway don’t take files.')
  handing?.(ready)
  const before = new Set(ready.pending.map(({ id }) => id))
  if (files.length > 0) return (await sendWithFiles(ready, words, [...files])) ? { kind: 'sent' } : back('The gateway didn’t take it.')
  ready.send(words)
  const mine = ready.pending.find(({ id }) => !before.has(id))
  if (mine) await until(() => !ready.pending.some(({ id }) => id === mine.id), deadline, 50)
  // The room's own box takes this back only once it's on screen.
  if (ready.unsent !== words) return { kind: 'sent' }
  ready.unsent = null
  return back('The gateway didn’t take it.')
}
