/** How full a chat is, its totals so far, and Compress. The Simple view calls it the chat's memory. */
import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { compressFooter, contextRowValue, contextTitle, isFilling } from '@/features/profile/ContextPage'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import type { ChatThread } from '@/model/chat/ChatThread'
import { tokens } from '@/model/chat/chatModel'
import { modelName } from '@/model/chat/modelName'
import { useModel } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'
import { Bar } from '../kit/more'
import { Busy, Group, Note, PageScroll, Row } from '../kit/rows'
import { useTheme } from '../theme'

export function ContextPage({ thread: shared }: { thread: ChatThread }) {
  const theme = useTheme()
  const thread = useModel(shared)
  const { advancedView } = useChatPreferences()
  useEffect(() => {
    void shared.loadUsage()
  }, [shared])
  const { usage } = thread
  const context = usage?.context
  if (!usage || !context) {
    return (
      <PageScroll>
        <Group>
          <Note>The gateway hasn’t said how full this chat is yet.</Note>
        </Group>
      </PageScroll>
    )
  }
  const filling = isFilling(context)
  const about = context.estimated ? '~' : ''
  const compress = async () => {
    const ms = stopwatch()
    await thread.compress()
    watch('chat.compressed', { ms: ms(), before: context.percent, after: thread.usage?.context?.percent })
  }
  return (
    <PageScroll>
      <Group>
        <View style={styles.full}>
          <Text style={[styles.large, { color: theme.ink }]}>
            {advancedView ? `${about}${tokens(context.used)}` : contextRowValue(context, false)}
            {advancedView && <Text style={[styles.small, { color: theme.secondary }]}>{` of ${tokens(context.max)} tokens`}</Text>}
          </Text>
          <Bar share={context.percent / 100} color={filling ? theme.needsYouInk : undefined} label={contextTitle(advancedView)} speech={`${context.percent} percent full`} />
          {advancedView && <Text style={[styles.small, { color: filling ? theme.needsYouInk : theme.secondary }]}>{thread.model ? `${about}${context.percent}% of ${modelName(thread.model.name)}’s window` : contextRowValue(context, false)}</Text>}
        </View>
      </Group>
      {advancedView && (
        <Group title="This Chat So Far">
          <Row label="Sent to the model" value={tokens(usage.input)} />
          <Row label="Written by the model" value={tokens(usage.output)} />
          <Row label="Calls" value={usage.calls.toLocaleString()} />
          {usage.compressions > 0 && <Row label="Compressed" value={usage.compressions === 1 ? '1 time' : `${usage.compressions} times`} />}
        </Group>
      )}
      <Group footer={compressFooter({ advanced: advancedView, filling, canCompress: thread.canCompress, isCompressing: thread.isCompressing, canSend: thread.canSend })}>
        {thread.isCompressing ? <Busy label={advancedView ? 'Compressing… summarizing older messages.' : 'Making room…'} /> : <Row label={advancedView ? 'Compress Chat' : 'Make Room'} tone={filling ? 'needsYou' : 'accent'} disabled={!thread.canCompress} onPress={() => void compress()} />}
      </Group>
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  full: { gap: 10, padding: 16 },
  large: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  small: { fontSize: 15, fontWeight: '400' }
})
