/** Port of UsualUI/Call/CallPanels.swift (`CallSettingsPanel`): how the call sounds and what it runs on. The call goes on meanwhile. */
import { StyleSheet, View } from 'react-native'
import { useModel } from '@/model/observable'
import type { CallSession } from '@/model/voice/callSession'
import { voicePreferences } from '@/model/voice/callSettings'
import { Group, Row } from '../kit/rows'
import { EngineRow, engineAbout, LanguageRow, SpeedRow, VoiceRow } from './speaking'

export function CallSettings({ session }: { session: CallSession }) {
  const { engine, liveStatus, hasOwn } = useModel(session)
  const choice = useModel(voicePreferences).engine
  const isLive = engine === 'gptLive'
  const isGateway = engine === 'gateway'
  return (
    <View style={styles.sheet}>
      {isLive ? (
        <Group title="Call Settings" footer="Voice set on the gateway. OpenAI bills by the minute.">
          <Row label="Voice" value={liveStatus ? `${liveStatus.voice} · ${liveStatus.model}` : ''} />
          <Row label="Speed" detail="This voice sets its own pace" />
        </Group>
      ) : (
        <Group title="Call Settings" footer={isGateway ? 'Set the voice and language in Hermes. Its provider may charge you.' : undefined}>
          {hasOwn && !isGateway && <VoiceRow />}
          <SpeedRow />
          {hasOwn && !isGateway && <LanguageRow />}
        </Group>
      )}
      <Group footer={engineAbout(choice)}>
        <EngineRow onChange={() => void session.restart()} />
      </Group>
    </View>
  )
}

const styles = StyleSheet.create({ sheet: { padding: 16, paddingTop: 28, paddingBottom: 32, gap: 24 } })
