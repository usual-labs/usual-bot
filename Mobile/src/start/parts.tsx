/** What the screens before you're signed in share: their top, what went wrong and the lines at their foot. */
import * as Clipboard from 'expo-clipboard'
import { Image } from 'expo-image'
import { type ReactNode, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { describeError, type NamedGateway } from '@/gateway/errors'
import { independenceLine } from '@/features/settings/About'
import { reportProblem } from '@/features/report/reportRequests'
import { type ErrorCode, signInCode } from '@/model/report/errorCode'
import { stopwatch, watch } from '@/model/watch/watch'
import { mainPicture } from '../avatars'
import { RowButton } from '../kit/more'
import { Group, Note, Row } from '../kit/rows'
import { useTheme } from '../theme'

export function Heading({ title, line, link, showsMark = false }: { title: string; line?: string; link?: { title: string; href: string } | null; showsMark?: boolean }) {
  const theme = useTheme()
  return (
    <View style={styles.heading}>
      {showsMark && <Image source={mainPicture} style={styles.mark} contentFit="contain" accessible={false} />}
      <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
        {title}
      </Text>
      {line !== undefined && <Text style={[styles.line, { color: theme.secondary }]}>{line}</Text>}
      {link && (
        <Text style={[styles.line, styles.link, { color: theme.accent }]} accessibilityRole="link" accessibilityHint="Opens in Safari" onPress={() => void Linking.openURL(link.href)}>
          {link.title}
        </Text>
      )}
    </View>
  )
}

/** The buttons under a screen's groups. */
export function Buttons({ children }: { children: ReactNode }) {
  return <View style={styles.buttons}>{children}</View>
}

/** The trial's own line, and whose app this isn't. */
export function Fine({ children }: { children?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.fine}>
      <Text style={[styles.small, { color: theme.secondary }]}>This is the React Native trial, beside your real Usual Bot. It works with your real Bots: what you send here is sent.</Text>
      {children !== undefined && <Text style={[styles.small, { color: theme.secondary }]}>{children}</Text>}
      <Text style={[styles.small, { color: theme.secondary }]}>{independenceLine}</Text>
    </View>
  )
}

export interface Problem {
  words: string
  code: ErrorCode | null
}

/** What went wrong, with its code to look up or send. */
export function ProblemGroup({ problem, children }: { problem: Problem | null; children?: ReactNode }) {
  const [copied, setCopied] = useState<string | null>(null)
  if (!problem) return null
  const { words, code } = problem
  const copy = async () => {
    await Clipboard.setStringAsync(code!)
    setCopied(code)
  }
  return (
    <Group>
      <Note tone="danger">{words}</Note>
      {children}
      {code && <Row label={code} speech={`Error code ${code}`} trailing={<RowButton title={copied === code ? 'Copied' : 'Copy'} label={copied === code ? 'Copied' : 'Copy error code'} onPress={() => void copy()} />} />}
      {code && <Row label="Report a Problem…" onPress={() => reportProblem(code)} hint="Opens a report with this code, for you to read before sending" />}
    </Group>
  )
}

/** One thing at a time, with how it ended. `what` is for the log. */
export function useWork(gateway?: NamedGateway) {
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const run = async (what: string, work: () => Promise<void>) => {
    const ms = stopwatch()
    setBusy(true)
    setProblem(null)
    try {
      await work()
      watch('connect.done', { what, ms: ms() })
    } catch (error) {
      const code = signInCode(error)
      watch('problem.connect', { what, code, ms: ms() })
      setProblem({ words: describeError(error, gateway), code })
    } finally {
      setBusy(false)
    }
  }
  return { isBusy, problem, run }
}

const styles = StyleSheet.create({
  heading: { alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 8 },
  mark: { width: 96, height: 96, marginBottom: 12 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: '700', textAlign: 'center' },
  line: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  link: { fontWeight: '500', paddingVertical: 6 },
  buttons: { gap: 10 },
  fine: { gap: 10, paddingHorizontal: 16 },
  small: { fontSize: 13, lineHeight: 18, textAlign: 'center' }
})
