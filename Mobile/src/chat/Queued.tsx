/**
 * What waits to go, at the end of the chat instead of over its message box (Settings › Labs): outlined, not
 * filled, as nothing there has been said yet. Each has Edit, Send Now and Remove under it.
 */
import { type ReactNode, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { queuedLabel, queuedRowState } from '@/features/composer/QueuedMessages'
import { firstQueued, type QueueGroup, queueGroups } from '@/features/composer/queueGroups'
import { refName } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { shownFileName } from '@/model/chat/pastedText'
import { isSendingQueued, queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'
import { useModel } from '@/model/observable'
import { BarAction, BarIcon } from '../composer/bars/Bar'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { usePlace } from './place'

export function QueuedBubbles() {
  const { thread } = usePlace()
  useModel(thread)
  if (!thread) return null
  return (
    <View testID="queued" style={styles.groups}>
      {queueGroups(thread).map((group) => (
        <Group key={group.key} thread={thread} group={group} />
      ))}
    </View>
  )
}

function Group({ thread, group: { title, why, isPaused, messages } }: { thread: ChatThread; group: QueueGroup }) {
  const theme = useTheme()
  const [showsAll, setShowsAll] = useState(false)
  const more = messages.length - firstQueued
  return (
    <View style={styles.group}>
      <View style={styles.heading}>
        <Symbol name={isPaused ? 'pause.circle' : 'clock'} size={14} color={theme.secondary} />
        <Text accessibilityRole="header" style={{ flexShrink: 1, color: theme.secondary, fontSize: 13, lineHeight: 18 }}>
          <Text style={{ color: theme.ink, fontWeight: '600' }}>{title}</Text>
          {`  ${why}`}
        </Text>
        {isPaused && <BarAction title="Resume" label="Resume the queued messages" hint="Sends them one after another, in this order" disabled={!thread.canSend} onPress={() => thread.resumeQueue()} />}
      </View>
      {(showsAll ? messages : messages.slice(0, firstQueued)).map((message) => (
        <Queued key={message.id} thread={thread} message={message} />
      ))}
      {more > 0 && <BarAction title={showsAll ? 'Show Less' : `Show ${more} More`} onPress={() => setShowsAll(!showsAll)} />}
    </View>
  )
}

function Queued({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const theme = useTheme()
  const can = queuedRowState(thread, message)
  const files = queuedFiles(message).map((ref) => shownFileName(refName(ref)))
  return (
    <View style={styles.message}>
      <NotSaidYet label={message.isFromWidget ? 'Queued from a widget' : queuedLabel(message)}>
        {message.isFromWidget ? (
          // What a widget asks is for the Bot, as when it's sent at once: only taking it back is yours.
          <Text style={{ color: theme.secondary, fontSize: 16, fontStyle: 'italic' }}>From a widget</Text>
        ) : (
          <>
            {message.text !== '' && <Text style={{ color: isSendingQueued(message) ? theme.secondary : theme.ink, fontSize: 16, lineHeight: 22 }}>{message.text}</Text>}
            {files.map((name) => (
              <View key={name} style={styles.file}>
                <Symbol name="paperclip" size={12} color={theme.secondary} />
                <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.secondary, fontSize: 13 }}>
                  {name}
                </Text>
              </View>
            ))}
          </>
        )}
      </NotSaidYet>
      <View style={styles.actions}>
        {!message.isFromWidget && (
          <>
            <BarIcon symbol="pencil" label="Edit" hint={can.editHint} disabled={!can.canEdit} onPress={() => thread.editQueued(message)} />
            <BarIcon symbol="arrow.up" label="Send Now" hint={can.sendNowHint} disabled={!can.canSendNow} onPress={() => thread.sendNow(message)} />
          </>
        )}
        <BarIcon symbol="xmark" label="Remove" hint="Takes it out of the queue" disabled={!can.canRemove} onPress={() => thread.removeQueued(message)} />
      </View>
    </View>
  )
}

/** The outline of a message of yours that hasn't gone. */
export function NotSaidYet({ label, children }: { label?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel={label} style={[styles.outline, { borderColor: theme.secondary }]}>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  groups: { paddingTop: 10, gap: 14 },
  group: { alignItems: 'flex-end', gap: 6 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 40, minHeight: 24 },
  message: { alignItems: 'flex-end', paddingLeft: 56 },
  outline: { alignSelf: 'flex-end', gap: 4, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 18, paddingHorizontal: 13, paddingVertical: 8 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actions: { flexDirection: 'row', gap: 6 }
})
