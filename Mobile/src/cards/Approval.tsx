/**
 * A Bot asking to run a command, or in a sandbox to open a folder or reach a site. It says what a
 * command does in plain words and keeps it behind Show Command, with the wider allows under More.
 */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { approvalExplanation, approvalTitles, isWider } from '@/features/thread/cards/cardWords'
import { approvalHeading, type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { watch } from '@/model/watch/watch'
import { Button, ButtonFace, PlainButton } from '../Controls'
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

/** Makes a line of small text 44 points tall to a finger. Below, it stops where the answers start. */
const showSlop = { top: 16, bottom: 12, left: 10, right: 10 }

const symbols: Record<ApprovalKind, string> = { command: 'terminal', folder: 'folder', site: 'globe' }

export function Approval({ approval, name, disabled, onAnswer }: { approval: ApprovalShown; name: string; disabled: boolean; onAnswer: (choice: ApprovalChoice) => void }) {
  const theme = useTheme()
  const [showsCommand, setShowsCommand] = useState(false)
  const kind = approval.kind ?? 'command'
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  const answer = (choice: ApprovalChoice) => {
    watch('card.answered', { card: 'approval', about: kind, answer: choice })
    onAnswer(choice)
  }
  const button = (choice: ApprovalChoice) => <Button key={choice} title={approvalTitles[choice]} prominent={choice === 'once'} fills disabled={disabled} hint={approvalExplanation(choice, kind, name)} onPress={() => answer(choice)} />
  // The one that allows least first, and Always allow furthest from it.
  const order = (['once', 'deny', 'session', 'always'] as const).filter((choice) => approval.choices.includes(choice))
  const wider = order.filter(isWider)

  return (
    <Card title={approvalHeading(approval, name)} symbol={symbols[kind]}>
      {/* A folder or site shows its path or host, which reads as one. */}
      {kind !== 'command' && <CodeBox>{approval.command}</CodeBox>}
      {words !== '' && <Words>{words}</Words>}
      {kind === 'command' && (
        <>
          {showsCommand && <CodeBox>{approval.command}</CodeBox>}
          <PlainButton onPress={() => setShowsCommand(!showsCommand)} accessibilityRole="button" accessibilityState={{ expanded: showsCommand }} hitSlop={showSlop} style={styles.show}>
            <Text style={{ color: theme.secondary, fontSize: 14 }}>{showsCommand ? 'Hide Command' : 'Show Command'}</Text>
          </PlainButton>
        </>
      )}
      <Side>{(['deny', 'once'] as const).filter((choice) => approval.choices.includes(choice)).map((choice) => button(choice))}</Side>
      {wider.length > 0 && (
        <Menu label="More" hint="Allows more than this once" disabled={disabled} entries={wider.map((choice) => ({ kind: 'item', label: approvalTitles[choice], detail: approvalExplanation(choice, kind, name), onSelect: () => answer(choice) }))}>
          <View style={disabled && { opacity: 0.4 }}>
            <ButtonFace title="More" />
          </View>
        </Menu>
      )}
      {disabled && <Reconnecting />}
    </Card>
  )
}

const styles = StyleSheet.create({
  show: { alignSelf: 'flex-start' }
})
