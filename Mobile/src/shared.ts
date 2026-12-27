/** What the share sheet (`native/share`) left for a Bot or a room: sent in its chat, which opens. */
import { Alert } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { stopwatch, watch } from '@/model/watch/watch'
import { native, type SharedItem } from '../modules/share-box'
import { attached, attachment } from './composer/attached'
import { sendDraft } from './composer/send'
import { openChat } from './navigation'
import { sendInRoom } from './outside/rooms'
import { noteMessaged } from './outside/suggestions'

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
  const { chat } = item
  openChat(chat, item.name)
  void noteMessaged(gateway, chat)
  const files = item.files.map(({ uri, name }) => attachment(uri, name))
  if (chat.startsWith('room:')) {
    const outcome = await sendInRoom(gateway, chat, item.text, files, Date.now() + readyMs)
    if (outcome.kind === 'failed') {
      attached.add(chat, files)
      Alert.alert(`Not sent to ${item.name}`, outcome.reason)
    }
    return watch('share.sent', { ms: ms(), way: 'room', sent: outcome.kind === 'sent' })
  }
  const thread = gateway.thread(chat)
  const draft = gateway.drafts.entry(chat)
  if (files.length === 0) {
    thread.sendWhenAble(item.text)
    return watch('share.sent', { ms: ms(), way: 'outbox' })
  }
  // What you were writing there already stays.
  const before = draft.text
  draft.setText(item.text)
  attached.add(chat, files)
  while (!thread.canSendAttachments && ms() < readyMs) await new Promise((resolve) => setTimeout(resolve, 100))
  const isSent = thread.canSendAttachments && (await sendDraft(thread, draft))
  watch('share.sent', { ms: ms(), way: 'files', sent: isSent })
  if (isSent) draft.setText(before)
}
