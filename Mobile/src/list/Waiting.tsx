/** "Waiting on you" over the chats, and its sheet: approvals answered in place, a room reply that stopped tried again, the rest opened in their chat. */
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { sidebarWaitingRows, type WaitingRow } from '@/model/sidebar/waiting'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { ContactAvatar } from '../kit/Avatar'
import { openSheet } from '../kit/pages'
import { PageScroll } from '../kit/rows'
import { openChat } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

/** Kept up to date by the gateway, and by each chat listed as its requests are answered. */
function useWaiting(gateway: GatewayModel): WaitingRow[] {
  useModel(gateway)
  const { advancedView } = useChatPreferences()
  const [, again] = useState(0)
  const rows = sidebarWaitingRows(gateway, advancedView)
  const chats = [...new Set(rows.map((row) => row.contact.id))].join('\n')
  useEffect(() => {
    const stops = chats.split('\n').flatMap((id) => (gateway.existingThread(id) ?? gateway.rooms.get(id))?.subscribe(() => again((count) => count + 1)) ?? [])
    return () => stops.forEach((stop) => stop())
  }, [gateway, chats])
  return rows
}

export function openWaiting(gateway: GatewayModel) {
  openSheet({ title: 'Waiting on you', name: 'waiting', render: (close) => <WaitingPage gateway={gateway} close={close} /> })
}

export function WaitingEntry({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const { length } = useWaiting(gateway)
  if (!length) return null
  return (
    <Pressable onPress={() => openWaiting(gateway)} accessibilityRole="button" accessibilityLabel={`Waiting on you, ${length} waiting`} style={({ pressed }) => [styles.entry, pressed && { backgroundColor: theme.selection }]}>
      <Symbol name="hand.raised.fill" size={17} color={theme.needsYouInk} />
      <Text style={[styles.title, { color: theme.ink }]}>Waiting on you</Text>
      <View style={[styles.count, { backgroundColor: theme.needsYouInk }]}>
        <Text style={{ color: theme.pane, fontSize: 13, fontWeight: '600' }}>{length}</Text>
      </View>
    </Pressable>
  )
}

function WaitingPage({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  const theme = useTheme()
  const rows = useWaiting(gateway)
  const isOnline = gateway.isDemo || gateway.onlineLink !== null
  const open = ({ contact }: WaitingRow) => {
    close()
    openChat(contact.id, contact.name)
  }
  return (
    <PageScroll>
      {rows.map((row) => (
        <WaitingCard key={row.id} row={row} isOnline={isOnline} open={() => open(row)} />
      ))}
      {rows.length === 0 && (
        <View style={styles.none}>
          <Symbol name="checkmark.circle" size={34} color={theme.secondary} />
          <Text style={[styles.title, { color: theme.ink }]}>Nothing is waiting on you</Text>
          <Text style={[styles.words, { color: theme.secondary }]}>When a Bot needs an approval, an answer or a sign-in, it shows here.</Text>
        </View>
      )}
    </PageScroll>
  )
}

function WaitingCard({ row, isOnline, open }: { row: WaitingRow; isOnline: boolean; open: () => void }) {
  const theme = useTheme()
  // The Simple view says what a command does, in words.
  const showsCommand = useChatPreferences().advancedView && row.action.kind === 'approve'
  const { action } = row
  const answered = (kind: string, run: () => void) => () => {
    watch('waiting.answered', { kind })
    run()
  }
  return (
    <View style={[styles.card, { backgroundColor: theme.group }]}>
      <View style={styles.asked}>
        <ContactAvatar contact={row.avatar ?? row.contact} members={[]} size={36} showsStatus={false} />
        <View style={styles.asking}>
          <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 21 }}>{row.title}</Text>
          {row.detail && <Text style={[styles.detail, { color: theme.secondary }, showsCommand && { fontFamily: 'Menlo', fontSize: 13 }]}>{row.detail}</Text>}
        </View>
      </View>
      <View style={styles.buttons}>
        {/* Offline, an answer couldn't reach the Bot. */}
        {action.kind === 'approve' && (
          <>
            <Button title="Don’t Allow" fills disabled={!isOnline} hint={`Doesn’t run it. ${row.contact.name} is told and carries on.`} onPress={answered('deny', () => action.answer('deny'))} />
            <Button title="Allow Once" fills prominent disabled={!isOnline} hint="Allows it this time only." onPress={answered('once', () => action.answer('once'))} />
          </>
        )}
        {action.kind === 'retry' && (
          <>
            <Button title="Open" fills onPress={open} />
            <Button title="Try Again" fills prominent disabled={!isOnline} onPress={answered('retry', action.retry)} />
          </>
        )}
        {action.kind === 'open' && <Button title="Open" fills prominent onPress={open} />}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  entry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  title: { flex: 1, fontSize: 17, fontWeight: '500' },
  count: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
  none: { alignItems: 'center', gap: 8, paddingVertical: 48 },
  words: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  card: { borderRadius: 22, borderCurve: 'continuous', padding: 14, gap: 12 },
  asked: { flexDirection: 'row', gap: 12 },
  asking: { flex: 1, gap: 3 },
  detail: { fontSize: 14, lineHeight: 19 },
  buttons: { flexDirection: 'row', gap: 10 }
})
