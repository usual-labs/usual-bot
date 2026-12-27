/**
 * Port of UsualUI/Call/CallTray.swift: the call, in the message box's own glass above its row, so the
 * chat moves up and nothing covers it. The Bot's picture, its voice, the call's time, then settings,
 * mute and End. What's wrong is a line above. No transcript: the call's words are in the chat.
 */
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { announce } from '@/components/announce'
import { callFailed, trayClock, trayLine } from '@/features/voice/trayLook'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import type { CallSession } from '@/model/voice/callSession'
import { buttonSize } from '../composer/BoxButtons'
import { Button } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import { openSheet } from '../kit/pages'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { CallSettings } from './CallSettings'
import { TrayVoice } from './TrayVoice'

export function CallTray({ session, contact, onEnd }: { session: CallSession; contact: Contact; onEnd: () => void }) {
  const theme = useTheme()
  useModel(session)
  const { fontScale } = useWindowDimensions()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const failed = callFailed(session)
  const muted = session.call?.muted === true && !failed
  const line = trayLine(session)
  const clock = trayClock(session, now)
  const status = session.status(contact.name)
  const openSettings = () => openSheet({ title: 'Call Settings', name: 'call-settings', render: () => <CallSettings session={session} /> }, true)

  // The chosen engine can't run: the settings open, to choose another.
  const { wantsSettings } = session
  useEffect(() => {
    if (wantsSettings) openSettings()
    // Once each time it's wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsSettings])
  const said = line?.text
  useEffect(() => {
    if (said) AccessibilityInfo.announceForAccessibility(said)
  }, [said])
  // Said when what the call is doing changes, not each time the bars move.
  useEffect(() => announce(status), [status])

  return (
    <View accessibilityLabel={`Voice call with ${contact.name}`} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }}>
      {line && (
        <View style={[styles.line, { borderBottomColor: theme.border }]} accessibilityRole="alert">
          <Text style={[styles.words, { color: theme.secondary }]}>{line.text}</Text>
          <View style={styles.choices}>
            {line.tryAgain && <Button title="Try Again" onPress={() => void session.restart()} />}
            {line.useOnDevice && <Button title="Use On-device" hint="Goes on with this iPhone’s speech" onPress={() => void session.useOnDevice()} />}
            {line.useGateway && <Button title="Use Gateway" hint="Goes on with the Bot’s speech on the gateway" onPress={() => void session.useGateway()} />}
          </View>
        </View>
      )}
      <View style={styles.row}>
        {fontScale < 1.7 && <BotAvatar contact={{ ...contact, activity: 'idle' }} size={buttonSize} showsStatus={false} />}
        <View style={styles.voice} accessible accessibilityRole="image" accessibilityLabel={status}>
          <TrayVoice session={session} contact={contact} />
        </View>
        <View style={[styles.clock, { backgroundColor: theme.chip }]} accessible accessibilityRole="timer" accessibilityLabel={clock.spoken}>
          <Text style={[styles.time, { color: clock.faint ? theme.secondary : theme.ink }]} maxFontSizeMultiplier={1.6} numberOfLines={1}>
            {clock.text}
          </Text>
        </View>
        <View style={styles.buttons}>
          <TrayButton symbol="gearshape" label="Call settings" onPress={openSettings} />
          <TrayButton symbol={muted ? 'mic.slash' : 'mic'} label={muted ? 'Unmute' : 'Mute'} isOn={muted} disabled={failed} onPress={() => session.call && (session.call.muted = !session.call.muted)} />
          <TrayButton symbol="phone.down.fill" label="End call" ends onPress={onEnd} />
        </View>
      </View>
    </View>
  )
}

function TrayButton({ symbol, label, onPress, isOn = false, ends = false, disabled = false }: { symbol: string; label: string; onPress: () => void; isOn?: boolean; ends?: boolean; disabled?: boolean }) {
  const theme = useTheme()
  const fill = ends ? theme.callEnd : isOn ? theme.ink : theme.chip
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={5} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: isOn }} style={({ pressed }) => [styles.button, { backgroundColor: fill, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <Symbol name={symbol} size={ends ? 21 : 17} color={ends ? '#ffffff' : isOn ? theme.pane : theme.ink} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  line: { alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  words: { fontSize: 14, lineHeight: 19, textAlign: 'center' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 6 },
  voice: { flex: 1, minWidth: 20, height: buttonSize, justifyContent: 'center' },
  // As wide as “Connecting…”, so nothing moves when the call comes up.
  clock: { minWidth: 114, height: buttonSize, borderRadius: buttonSize / 2, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  time: { fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  buttons: { flexDirection: 'row', gap: 8 },
  button: { width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2, alignItems: 'center', justifyContent: 'center' }
})
