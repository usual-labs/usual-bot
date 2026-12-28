/** What the share sheet (`native/share`) left for a Bot or a room: sent in its chat, which opens. */
import { Alert } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import { used } from '@/model/watch/used'
import { stopwatch, watch } from '@/model/watch/watch'
import { native, type SharedItem } from '../modules/share-box'
import { goingOut } from './chat/going'
import { attached, attachment, type PhoneAttachment } from './composer/attached'
import { sendFiles } from './composer/send'
import { openChat } from './navigation'
import { sendInRoom } from './outside/rooms'
import { noteMessaged } from './outside/suggestions'
import { until } from './outside/until'

/** How long the chat gets to be ready before the shared thing just waits in its message box. */
const readyMs = 25_000

export async function takeShared(app: AppModel) {
  for (const item of (await native?.take()) ?? []) await sendShared(app, item)
}

async function sendShared(app: AppModel, item: SharedItem) {
  watch('share.taken', { files: item.files.length, lost: item.lost, characters: item.text.length, choosing_ms: Math.round(item.sent - item.opened), waited_ms: Math.round(Date.now() - item.sent), sheet_mb: item.memoryMB })
  const gateway = app.active
  if (!gateway || gateway.id !== item.gateway) {
    watch('problem.share_gateway')
    return Alert.alert(`Not sent to ${item.name}`, 'It’s on another gateway. Switch to that one, then share it again.')
  }
  const ms = stopwatch()
  const deadline = Date.now() + readyMs
  const { chat } = item
  const files = item.files.map(({ uri, name }) => attachment(uri, name))
  const isRoom = chat.startsWith('room:')
  used('share')
  if (!isRoom && files.length === 0) {
    openChat(chat, item.name)
    void noteMessaged(gateway, chat)
    gateway.thread(chat).sendWhenAble(item.text)
    return watch('share.sent', { ms: ms(), way: 'outbox' })
  }
  // In the chat before it opens, so that's what you see there.
  const going = goingOut.start(chat, item.text, files)
  openChat(chat, item.name)
  void noteMessaged(gateway, chat)
  const problem = isRoom
    ? await sendInRoom(gateway, chat, item.text, files, deadline, (room) => goingOut.hand(chat, going, room)).then((outcome) => (outcome.kind === 'failed' ? outcome.reason : null))
    : await sendInChat(gateway.thread(chat), item.text, files, deadline, going)
  if (problem !== null) {
    if (!isRoom) gateway.drafts.append(chat, item.text)
    attached.add(chat, files)
    Alert.alert(`Not sent to ${item.name}`, problem)
  }
  goingOut.end(chat, going)
  watch('share.sent', { ms: ms(), way: isRoom ? 'room' : 'files', sent: problem === null })
}

/** Why it didn't go; `null` when it did. */
async function sendInChat(thread: ChatThread, words: string, files: readonly PhoneAttachment[], deadline: number, going: string): Promise<string | null> {
  if (!(await until(() => thread.takesAttachments, deadline, 100))) return 'Usual Bot couldn’t reach your gateway. It’s in the message box, to send once you’re connected.'
  goingOut.hand(thread.contactId, going, thread)
  return (await sendFiles(words, files, (text, all) => thread.sendWithAttachments(text, all))) ? null : 'The gateway didn’t take it. It’s in the message box, to try again.'
}
