/**
 * What's wrong with the whole gateway, over the chats instead of over each chat's message box (Settings ›
 * Labs): it can't be reached, and a subscription near its limit. In a chat, where the list isn't in sight,
 * a mark in its top opens the first.
 */
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { connectionCardWords, usePlanWarnings } from '@/features/sidebar/gatewayNotices'
import { dismissLimit } from '@/features/usage/dismissedLimits'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useLabs } from '@/model/settings/labs'
import { isUsedUp, limitCardWords } from '@/model/usage/planLimit'
import { BarIcon } from '../composer/bars/Bar'
import { useUnreachable } from '../composer/bars/useUnreachable'
import { Button } from '../Controls'
import { HeaderButton } from '../kit/HeaderButton'
import { openSheet } from '../kit/pages'
import { LeadSymbol } from '../Symbol'
import { useTheme } from '../theme'

export function GatewayCards({ gateway }: { gateway: GatewayModel }) {
  return useLabs().clearBox ? <Cards gateway={gateway} /> : null
}

function Cards({ gateway }: { gateway: GatewayModel }) {
  const isUnreachable = useUnreachable(gateway.linkState)
  const limits = usePlanWarnings(gateway)
  return (
    <>
      {isUnreachable && <ConnectionCard gateway={gateway} />}
      {limits.map(({ warning, members }) => {
        const isUp = isUsedUp(warning.limit)
        // Near a limit it can be hidden until the next band; past one it stays, as no reply comes until then.
        return <Card key={warning.dismissKey} {...limitCardWords(warning, members.map(({ name }) => name))} symbol={isUp ? 'exclamationmark.octagon' : 'exclamationmark.triangle'} isBad={isUp} hide={isUp ? undefined : () => dismissLimit(warning.dismissKey)} />
      })}
    </>
  )
}

const symbolOf = (gateway: GatewayModel) => (gateway.linkState.hasNetwork ? 'wifi.exclamationmark' : 'wifi.slash')

/** In a chat's top once the gateway has been out of reach a while. */
export function ConnectionMark({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const { title } = connectionCardWords(gateway.linkState)
  return <HeaderButton symbol={symbolOf(gateway)} label={title} tone={theme.needsYouInk} onPress={() => openSheet({ title, name: 'connection', render: (close) => <ConnectionSheet gateway={gateway} close={close} /> }, true)} />
}

function ConnectionSheet({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  const isBack = useModel(gateway).linkState.isOnline
  return (
    <View style={styles.sheet}>
      {isBack ? (
        <>
          <Card title="Connected" detail="Your gateway is back." symbol="checkmark.circle" isGood />
          <Button title="Done" onPress={close} />
        </>
      ) : (
        <ConnectionCard gateway={gateway} />
      )}
    </View>
  )
}

function ConnectionCard({ gateway }: { gateway: GatewayModel }) {
  const { linkState } = gateway
  const isTrying = linkState.kind === 'connecting'
  return (
    <Card {...connectionCardWords(linkState)} symbol={symbolOf(gateway)}>
      {linkState.hasNetwork && <Button title={isTrying ? 'Connecting…' : 'Retry'} disabled={isTrying} hint="Tries your gateway again now" onPress={() => gateway.reconnect()} />}
    </Card>
  )
}

function Card({ title, detail, symbol, isBad = false, isGood = false, hide, children }: { title: string; detail: string; symbol: string; isBad?: boolean; isGood?: boolean; hide?: () => void; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: theme.bubble }]}>
      <View style={styles.top}>
        <LeadSymbol name={symbol} size={18} line={21} color={isBad ? theme.danger : isGood ? theme.online : theme.needsYouInk} />
        <View style={styles.words}>
          <Text accessibilityRole="header" style={{ color: theme.ink, fontSize: 16, lineHeight: 21, fontWeight: '600' }}>
            {title}
          </Text>
          <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
        </View>
        {hide && <BarIcon symbol="xmark" label="Hide this warning" onPress={hide} />}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 14, borderRadius: 18, borderCurve: 'continuous', marginHorizontal: 12, marginVertical: 6 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  words: { flex: 1, gap: 2 },
  sheet: { paddingHorizontal: 8, paddingTop: 24, paddingBottom: 32, gap: 8 }
})
