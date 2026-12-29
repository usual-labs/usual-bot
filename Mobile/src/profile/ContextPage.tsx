/** How full a chat's context is, called its memory, and Make Room. */
import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { compressFooter, contextRowValue, contextTitle, isFilling } from '@/features/profile/ContextPage'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'
import { Bar } from '../kit/more'
import { Busy, Group, Note, PageScroll, Row } from '../kit/rows'
import { useTheme } from '../theme'

export function ContextPage({ thread: shared }: { thread: ChatThread }) {
  const theme = useTheme()
  const thread = useModel(shared)
  useEffect(() => {
    void shared.loadUsage()
  }, [shared])
  const context = thread.usage?.context
  if (!context) {
    return (
      <PageScroll>
        <Group>
          <Note>The gateway hasn’t said how full this chat is yet.</Note>
        </Group>
      </PageScroll>
    )
  }
  const filling = isFilling(context)
  const compress = async () => {
    const ms = stopwatch()
    await thread.compress()
    watch('chat.compressed', { ms: ms(), before: context.percent, after: thread.usage?.context?.percent })
  }
  return (
    <PageScroll>
      <Group>
        <View style={styles.full}>
          <Text style={[styles.large, { color: theme.ink }]}>{contextRowValue(context)}</Text>
          <Bar share={context.percent / 100} color={filling ? theme.needsYouInk : undefined} label={contextTitle} speech={`${context.percent} percent full`} />
        </View>
      </Group>
      <Group footer={compressFooter({ filling, canCompress: thread.canCompress, isCompressing: thread.isCompressing, canSend: thread.canSend })}>
        {thread.isCompressing ? <Busy label="Making room…" /> : <Row label="Make Room" tone={filling ? 'needsYou' : 'accent'} disabled={!thread.canCompress} onPress={() => void compress()} />}
      </Group>
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  full: { gap: 10, padding: 16 },
  large: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] }
})
