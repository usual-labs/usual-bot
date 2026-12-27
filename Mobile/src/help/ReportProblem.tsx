/** Report a Problem: everything a report holds, for you to read, and nothing goes until you send it yourself. */
import * as Clipboard from 'expo-clipboard'
import { File, Paths } from 'expo-file-system'
import { useEffect, useMemo, useState } from 'react'
import { Linking, Platform, ScrollView, Share, StyleSheet, Text } from 'react-native'
import type { ErrorCode } from '@/model/report/errorCode'
import { problemReport, reportedHermesVersion, reportIssue, reportSections, reportText } from '@/model/report/problemReport'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { sayProblem } from '../kit/dialogs'
import type { Page } from '../kit/pages'
import { asTallAsInside, Foot, Group, PageScroll, Row, TextRow } from '../kit/rows'
import { useTheme } from '../theme'
import { screensFrom } from '../updates'
import { phoneEvents } from './phoneEvents'

export const reportPage = ({ code }: { code: ErrorCode | null }): Page => ({ title: 'Report a Problem', name: 'report', render: () => <ReportProblem code={code} /> })

function ReportProblem({ code }: { code: ErrorCode | null }) {
  const app = useApp()
  const theme = useTheme()
  const [words, setWords] = useState('')
  const [version, setVersion] = useState<string | null>(null)
  const [isCopied, setCopied] = useState(false)
  const [isTooLong, setTooLong] = useState(false)
  useEffect(() => {
    let isHere = true
    void reportedHermesVersion(app).then((read) => isHere && setVersion(read))
    return () => {
      isHere = false
    }
  }, [app])
  // Read once on opening, and when the version comes: the log moves on while you write.
  const report = useMemo(() => {
    const now = Date.now()
    const made = problemReport(app, code, { version, now, place: { app: `Usual Bot for iPhone, the trial. ${screensFrom()}`, browser: `iPhone, iOS ${Platform.Version}` } })
    // Each starts with how long ago it was, so the longest ago comes first.
    return { ...made, events: [...made.events, ...(app.isDemo ? [] : phoneEvents(made.minutes, now))].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)) }
  }, [app, code, version])
  const text = reportText(report, words)

  const copy = async () => {
    await Clipboard.setStringAsync(text)
    watch('report.copied')
    setCopied(true)
  }
  const share = async () => {
    try {
      const file = new File(Paths.cache, 'Usual Bot problem report.txt')
      file.write(text)
      const { action } = await Share.share({ url: file.uri })
      watch('report.shared', { how: action })
    } catch (error) {
      sayProblem('The report wasn’t shared', error)
    }
  }
  const openIssue = async () => {
    const issue = reportIssue(report, words)
    if (!issue.carriesReport) await Clipboard.setStringAsync(text)
    setTooLong(!issue.carriesReport)
    watch('report.issue', { carries: issue.carriesReport })
    await Linking.openURL(issue.url)
  }

  return (
    <PageScroll>
      <Group title="What happened" footer="What you did, and what you expected instead. This goes as you write it.">
        <TextRow label="What happened" isHidden multiline placeholder="What happened" value={words} onChangeText={setWords} autoCapitalize="sentences" autoCorrect />
      </Group>
      <Group title="What’s included" footer="This is all of it, besides your words.">
        {reportSections(report).map((section) => (
          <Row
            key={section.title}
            label={section.title}
            detail={
              section.isEvents ? (
                <ScrollView horizontal style={[asTallAsInside, styles.events, { backgroundColor: theme.codeFill }]}>
                  <Text selectable style={[styles.mono, { color: theme.ink }]}>
                    {section.lines.join('\n')}
                  </Text>
                </ScrollView>
              ) : (
                section.lines.join('\n')
              )
            }
          />
        ))}
      </Group>
      <Group title="What’s left out">
        <Row label="Messages, Bot and chat names, and file names" symbol="doc.text" />
        <Row label="Your gateway’s address: only what kind of address it is" symbol="network" />
        <Row label="Sign-in tokens, and anything that identifies a chat, a reply or a device" symbol="key" />
      </Group>
      <Group
        title="Send it yourself"
        footer={
          <>
            {isTooLong && <Foot tone="needsYou">The report was too long for a link, so it’s copied: paste it into the issue.</Foot>}
            <Foot>Nothing leaves this iPhone until you choose here. A GitHub issue has the report in its link, so GitHub gets it before you submit, and once submitted anyone can read it.</Foot>
            <Foot>Usual Bot is an independent app, not made by Nous Research, so report Hermes’s own problems to Hermes.</Foot>
          </>
        }
      >
        <Row label="Share Report…" symbol="square.and.arrow.up" onPress={() => void share()} />
        <Row label={isCopied ? 'Copied' : 'Copy Report'} symbol={isCopied ? 'checkmark' : 'doc.on.doc'} onPress={() => void copy()} />
        <Row label="Open a GitHub Issue…" symbol="arrow.up.right.square" onPress={() => void openIssue()} hint="Opens a new issue in your browser, filled in, for you to read and submit" />
      </Group>
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  events: { marginTop: 4, borderRadius: 8, padding: 8 },
  mono: { fontFamily: 'Menlo', fontSize: 11.5, lineHeight: 16 }
})
