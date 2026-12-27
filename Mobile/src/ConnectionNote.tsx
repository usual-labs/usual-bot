import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { linkNote, linkNoteDelayMs, linkNoteText } from '@/gateway/linkStatus'
import { connectionNoticeText, useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Button } from './Controls'
import { useTheme } from './theme'

/** Whether the gateway is there: nothing while all is well, a word after a moment, why and Retry after ten seconds. */
export function ConnectionNote({ gateway, subject, thread }: { gateway: GatewayModel; subject: string; thread?: ChatThread }) {
  const theme = useTheme()
  const state = gateway.linkState
  const noticed = useConnectionNoticed(state)
  const note = linkNote(state, thread?.isCatchingUp)
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (note === null) return setWaited(false)
    const timer = setTimeout(() => setWaited(true), linkNoteDelayMs)
    return () => clearTimeout(timer)
  }, [note])
  if (note === null || !(waited || noticed)) return null
  return (
    <View style={[styles.note, { backgroundColor: theme.floating, borderColor: theme.border }]} accessibilityLiveRegion="polite">
      <Text style={[styles.words, { color: theme.ink }]}>{noticed ? `${connectionNoticeText(state, subject, thread?.detachedAt ?? null)}${state.problem ? ` ${state.problem}` : ''}` : linkNoteText[note]}</Text>
      {noticed && state.hasNetwork && <Button title="Retry" onPress={() => gateway.reconnect()} />}
    </View>
  )
}

const styles = StyleSheet.create({
  note: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: '94%', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 8 },
  words: { flexShrink: 1, fontSize: 14, lineHeight: 19 }
})
