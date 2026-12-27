/** What isn't a message to you: background work, Bots writing to each other, a plugin's card. One line each, and a tap shows the rest. */
import { createContext, useContext, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { answersTitle, answerTitle, askTitle, helperTitle, processTitle } from '@/features/thread/lineWords'
import { type BotAnswer, botDisplayName } from '@/model/chat/botTalk'
import { pluginName } from '@/model/chat/pluginCard'
import { parseHelperReport, parseProcessReport } from '@/model/chat/resultReports'
import type { Content } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import { useTheme } from './theme'

/** The gateway's Bots, to name the ones a message went to or came from. */
export const Bots = createContext<Contact[]>([])

export function Line({ content }: { content: Content }) {
  const theme = useTheme()
  const bots = useContext(Bots)
  const [isOpen, setIsOpen] = useState(false)
  const line = lineOf(content, (handle) => botDisplayName(bots, handle))
  if (!line) return null
  const opens = line.detail.trim() !== ''
  return (
    <View style={styles.line}>
      <Pressable onPress={() => setIsOpen(!isOpen)} disabled={!opens} hitSlop={6} accessibilityRole={opens ? 'button' : 'text'} accessibilityState={opens ? { expanded: isOpen } : undefined}>
        <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }} numberOfLines={isOpen ? undefined : 2}>
          {line.title}
          {opens ? (isOpen ? '  ⌄' : '  ›') : ''}
        </Text>
      </Pressable>
      {isOpen && (
        <Text selectable style={[styles.detail, { color: theme.ink, borderColor: theme.border }]}>
          {line.detail.trim()}
        </Text>
      )}
    </View>
  )
}

/** The line's words and what's behind it; `null` for what the web's Simple view leaves out too. */
export function lineOf(content: Content, name: (handle: string) => string): { title: string; detail: string } | null {
  switch (content.kind) {
    case 'result': {
      const process = parseProcessReport(content.detail)
      if (process) return { title: processTitle(process), detail: `${process.command}\n\n${process.output || 'No output'}` }
      const helpers = parseHelperReport(content.detail)
      if (helpers) return { title: helperTitle(helpers), detail: helpers.tasks.map((task) => [task.goal, task.text].filter(Boolean).join('\n')).join('\n\n') }
      return { title: content.title, detail: content.detail }
    }
    case 'botMessage':
      return { title: `Message from ${content.from}`, detail: content.text }
    case 'botAsk':
      return { title: askTitle(content.ask, name, false), detail: [content.ask.error, content.ask.message].filter(Boolean).join('\n\n') }
    case 'botAnswer':
      return content.answers.length === 1
        ? { title: answerTitle(content.answers[0]!, name(content.answers[0]!.from)), detail: said(content.answers[0]!) }
        : { title: answersTitle(content.answers), detail: content.answers.map((answer) => `${answerTitle(answer, name(answer.from))}\n${said(answer)}`.trim()).join('\n\n') }
    case 'pluginCard':
      return { title: `From ${pluginName(content.plugin)}`, detail: content.text }
    default:
      return null
  }
}

function said({ outcome }: BotAnswer): string {
  if (outcome.kind === 'answered') return outcome.text
  return outcome.kind === 'pending' || outcome.kind === 'failed' ? outcome.reason : ''
}

const styles = StyleSheet.create({
  line: { paddingVertical: 4, gap: 6 },
  detail: { fontSize: 15, lineHeight: 21, borderLeftWidth: 1.5, paddingLeft: 12, marginLeft: 2 }
})
