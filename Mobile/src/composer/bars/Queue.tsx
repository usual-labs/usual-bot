/** What waits to go, in order: held messages first, which Resume sends, then those the gateway sends as each reply ends. */
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { queuedLabel, queuedRowState } from '@/features/composer/QueuedMessages'
import { refName } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { shownFileName } from '@/model/chat/pastedText'
import { isSendingQueued, queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'
import { conjunction } from '../../kit/words'
import { Symbol } from '../../Symbol'
import { useTheme } from '../../theme'
import { BarAction, BarIcon } from './Bar'

export function Queue({ thread }: { thread: ChatThread }) {
  const theme = useTheme()
  const queued = thread.queuedOnGateway
  const heldByStop = queued.filter((item) => thread.isHeldByStop(item))
  const held = queued.filter((item) => item.isHeld)
  const waiting = queued.filter((item) => !item.isHeld && !thread.isHeldByStop(item))
  // One Resume sends both lists.
  const resume = <BarAction title="Resume" label="Resume the held messages" hint="Sends them one after another, in this order" disabled={!thread.canSend} onPress={() => thread.resumeQueue()} />
  const lists = [
    { words: 'Held after Stop. Your next message sends these first.', messages: heldByStop, action: resume },
    { words: 'Held. These aren’t sent until you resume.', messages: held, action: heldByStop.length === 0 ? resume : null },
    { words: thread.isAttached ? 'Queued. Each is sent when the reply before it ends.' : 'Queued on your gateway, which sends each when the reply before it ends.', messages: waiting, action: null }
  ].filter(({ messages }) => messages.length > 0)
  return (
    // Past a few they scroll, so a long queue leaves the chat its room.
    <ScrollView style={[styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]} contentContainerStyle={styles.lists} keyboardShouldPersistTaps="handled" accessibilityLabel="Queued messages">
      {lists.map(({ words, messages, action }) => (
        <View key={words} style={styles.list}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.about, { color: theme.secondary }]}>
              {words}
            </Text>
            {action}
          </View>
          {messages.map((message) => (
            <Queued key={message.id} thread={thread} message={message} />
          ))}
        </View>
      ))}
    </ScrollView>
  )
}

function Queued({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const theme = useTheme()
  const can = queuedRowState(thread, message)
  const files = conjunction(queuedFiles(message).map((ref) => shownFileName(refName(ref))))
  return (
    <View style={styles.message}>
      {message.isFromWidget ? (
        // What a widget asks is for the Bot, as when it's sent at once: only taking it back is yours.
        <Text style={[styles.words, { color: theme.secondary, fontStyle: 'italic' }]} accessibilityLabel="Queued from a widget">
          From a widget
        </Text>
      ) : (
        <>
          <View style={styles.said} accessible accessibilityLabel={queuedLabel(message, thread.isHeldByStop(message))}>
            {message.text !== '' && (
              <Text numberOfLines={2} style={{ color: isSendingQueued(message) ? theme.secondary : theme.ink, fontSize: 15, lineHeight: 20 }}>
                {message.text}
              </Text>
            )}
            {files !== '' && (
              <View style={styles.files}>
                <Symbol name="paperclip" size={12} color={theme.secondary} />
                <Text numberOfLines={1} style={{ flex: 1, color: theme.secondary, fontSize: 13 }}>
                  {files}
                </Text>
              </View>
            )}
          </View>
          <BarIcon symbol="pencil" label="Edit" hint={can.editHint} disabled={!can.canEdit} onPress={() => thread.editQueued(message)} />
          <BarIcon symbol="arrow.up" label="Send Now" hint={can.sendNowHint} disabled={!can.canSendNow} onPress={() => thread.sendNow(message)} />
        </>
      )}
      <BarIcon symbol="xmark" label="Remove" hint="Takes it out of the queue" disabled={!can.canRemove} onPress={() => thread.removeQueued(message)} />
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexGrow: 0, maxHeight: 190, borderWidth: 1, borderRadius: 19, borderCurve: 'continuous' },
  lists: { gap: 10, paddingLeft: 14, paddingRight: 8, paddingVertical: 9 },
  list: { gap: 6 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 6 },
  about: { flex: 1, fontSize: 13, lineHeight: 17, fontWeight: '600' },
  message: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  words: { flex: 1, fontSize: 15 },
  said: { flex: 1, gap: 2 },
  files: { flexDirection: 'row', alignItems: 'center', gap: 5 }
})
