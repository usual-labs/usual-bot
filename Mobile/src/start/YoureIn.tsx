/** Once for each gateway, after its first sign-in here: its Bots, the Simple or Advanced view until you've picked one, and up to three things worth doing. */
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import type { Page } from '../kit/pages'
import { Busy, Group, Note, PageScroll } from '../kit/rows'
import { viewRows } from '../settings/viewChoice'
import { WorthDoingRow } from '../settings/WorthDoing'
import { useTheme } from '../theme'

export const youreInPage = (gateway: GatewayModel): Page => ({ title: '', name: 'youre_in', render: (close) => <YoureIn gateway={gateway} close={close} /> })

/** A few of them, each over the edge of the one before. */
export function Faces({ bots, size }: { bots: Contact[]; size: number }) {
  const theme = useTheme()
  return (
    <View style={styles.faces} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bots.map((bot, index) => (
        <View key={bot.id} style={{ marginLeft: index === 0 ? 0 : -10, borderWidth: 2, borderColor: theme.window, borderRadius: size, backgroundColor: theme.window }}>
          <BotAvatar contact={bot} size={size} showsStatus={false} />
        </View>
      ))}
    </View>
  )
}

function YoureIn({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  const app = useApp()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  useModel(gateway)
  const checkup = useModel(gatewayCheckup(gateway))
  useChatPreferences()
  // Read once, so picking one doesn't hide the rows.
  const [asksView] = useState(() => !chatPreferences.viewChosen)
  const online = checkup.isOnline
  useEffect(() => {
    if (online && !checkup.hasChecked) void checkup.refresh()
  }, [checkup, online])
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent')
  const name = gatewayName(app.activeGateway ?? gateway.summary)
  const rows = checkup.worthDoing.slice(0, 3)
  const start = () => {
    watch('youre_in.start', { asked_view: asksView, chose: chatPreferences.viewChosen, worth_doing: rows.length })
    // The view shown counts as the one picked, so the next gateway doesn't ask again.
    if (asksView && !chatPreferences.viewChosen) chatPreferences.set('advancedView', chatPreferences.advancedView)
    close()
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.window }}>
      <PageScroll>
        <View style={styles.top}>
          {bots.length > 0 && <Faces bots={bots.slice(0, 5)} size={52} />}
          <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
            You’re in
          </Text>
          {gateway.contacts.length > 0 && <Text style={[styles.line, { color: theme.secondary }]}>{`${bots.length} ${bots.length === 1 ? 'Bot' : 'Bots'} on ${name}`}</Text>}
        </View>
        {asksView && (
          <Group title="View" footer="You can change it in Settings › General.">
            {viewRows()}
          </Group>
        )}
        {!online ? (
          <Group title="Worth doing">
            <Note>Checks when you’re back online.</Note>
          </Group>
        ) : !checkup.hasChecked ? (
          <Group>
            <Busy label="Checking Hermes…" />
          </Group>
        ) : (
          rows.length > 0 && (
            <Group title="Worth doing">
              {rows.map((row) => (
                <WorthDoingRow key={row.kind} gateway={gateway} row={row} name={name} />
              ))}
            </Group>
          )
        )}
      </PageScroll>
      <View style={[styles.start, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <Button title="Start Chatting" prominent onPress={start} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  faces: { flexDirection: 'row' },
  top: { alignItems: 'center', gap: 10 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  line: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  start: { paddingHorizontal: 20, paddingTop: 10 }
})
