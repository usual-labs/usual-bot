/**
 * A Bot asking to run a command, or in a sandbox to open a folder or reach a site. The Simple view
 * says what a command does in plain words and keeps it behind Show Command, with the wider allows
 * under More; Advanced shows the command and every answer.
 */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { approvalExplanation, approvalScope, approvalTitles, isWider } from '@/features/thread/cards/cardWords'
import { approvalHeading, type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { watch } from '@/model/watch/watch'
import { Button, ButtonFace } from '../Controls'
import { Menu } from '../kit/Menu'
import { useTheme } from '../theme'
import { Card, CodeBox, Reconnecting, Side, Words } from './Card'

export interface ApprovalShown {
  command: string
  description: string
  choices: readonly ApprovalChoice[]
  kind?: ApprovalKind
  readWrite?: boolean
}

const symbols: Record<ApprovalKind, string> = { command: 'terminal', folder: 'folder', site: 'globe' }

export function Approval({ approval, name, disabled, onAnswer }: { approval: ApprovalShown; name: string; disabled: boolean; onAnswer: (choice: ApprovalChoice) => void }) {
  const theme = useTheme()
  const { advancedView } = useChatPreferences()
  const [showsCommand, setShowsCommand] = useState(false)
  const kind = approval.kind ?? 'command'
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  const answer = (choice: ApprovalChoice) => {
    watch('card.answered', { card: 'approval', about: kind, answer: choice })
    onAnswer(choice)
  }
  const button = (choice: ApprovalChoice, fills = false) => <Button key={choice} title={approvalTitles[choice]} prominent={choice === 'once'} fills={fills} disabled={disabled} hint={approvalExplanation(choice, kind, name)} onPress={() => answer(choice)} />
  // The one that allows least first, and Always allow furthest from it.
  const order = (['once', 'deny', 'session', 'always'] as const).filter((choice) => approval.choices.includes(choice))
  const wider = order.filter(isWider)
  const scopes = order.flatMap((choice) => approvalScope(choice, kind, name) ?? [])

  return (
    <Card title={approvalHeading(approval, name)} symbol={symbols[kind]}>
      {advancedView ? (
        <>
          <CodeBox>{approval.command}</CodeBox>
          {approval.description !== '' && <Words tone="secondary">{approval.description}</Words>}
          <View style={styles.stack}>{order.map((choice) => button(choice))}</View>
          {scopes.map((line) => (
            <Words key={line} tone="secondary">
              {line}
            </Words>
          ))}
        </>
      ) : (
        <>
          {/* A folder or site shows its path or host, which reads as one. */}
          {kind !== 'command' && <CodeBox>{approval.command}</CodeBox>}
          {words !== '' && <Words>{words}</Words>}
          {kind === 'command' && (
            <>
              {showsCommand && <CodeBox>{approval.command}</CodeBox>}
              <Pressable onPress={() => setShowsCommand(!showsCommand)} accessibilityRole="button" accessibilityState={{ expanded: showsCommand }} hitSlop={10} style={styles.show}>
                <Text style={{ color: theme.secondary, fontSize: 14 }}>{showsCommand ? 'Hide Command' : 'Show Command'}</Text>
              </Pressable>
            </>
          )}
          <Side>{(['deny', 'once'] as const).filter((choice) => approval.choices.includes(choice)).map((choice) => button(choice, true))}</Side>
          {wider.length > 0 && (
            <Menu label="More" hint="Allows more than this once" disabled={disabled} entries={wider.map((choice) => ({ kind: 'item', label: approvalTitles[choice], detail: approvalExplanation(choice, kind, name), onSelect: () => answer(choice) }))}>
              <View style={disabled && { opacity: 0.4 }}>
                <ButtonFace title="More" />
              </View>
            </Menu>
          )}
        </>
      )}
      {disabled && <Reconnecting />}
    </Card>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  show: { alignSelf: 'flex-start' }
})
