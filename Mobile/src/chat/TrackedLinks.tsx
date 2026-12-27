/** Under a message, each pull request and issue it links to, with how it stands: its Bot's own Hermes looks. */
import * as Clipboard from 'expo-clipboard'
import { useContext, useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { announce } from '@/components/announce'
import { trackedIn } from '@/features/thread/replyLinks'
import { demoTrackedStatus, spokenTracked, type TrackedLink, type TrackedLinkStatus, trackedLabel, type TrackedState } from '@/model/chat/trackedLink'
import { trackedLinks } from '@/model/chat/trackedLinkStore'
import { GatewayStore } from '@/model/gateway/store'
import { Files } from '../files/source'
import { Menu } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { type Theme, useTheme } from '../theme'

GatewayStore.onWipe((gateway) => trackedLinks.forget(gateway))

export function TrackedLinks({ text }: { text: string }) {
  const links = trackedIn(text)
  if (links.length === 0) return null
  return (
    <View style={styles.chips}>
      {links.map(({ url, link }) => (
        <Chip key={url} url={url} link={link} />
      ))}
    </View>
  )
}

const symbols: Record<TrackedState, string> = { open: 'arrow.triangle.pull', draft: 'arrow.triangle.pull', closed: 'xmark.circle', merged: 'arrow.triangle.merge', triage: 'circle', unstarted: 'circle', backlog: 'circle.dashed', started: 'smallcircle.filled.circle', completed: 'checkmark.circle', canceled: 'xmark.circle' }

function colorOf(state: TrackedState | null, theme: Theme): string {
  if (state === 'open') return theme.online
  if (state === 'merged' || state === 'completed') return theme.merged
  if (state === 'closed') return theme.danger
  return state === 'started' ? theme.inProgress : theme.secondary
}

/** Where how it stands can't be told there's no chip, only the link in the words. */
function Chip({ url, link }: { url: string; link: TrackedLink }) {
  const theme = useTheme()
  const source = useContext(Files)
  const { gatewayId = null, profile = null, isDemo = false, isOnline = false } = source ?? {}
  const [status, setStatus] = useState<TrackedLinkStatus | null>(() => (isDemo ? demoTrackedStatus(link) : gatewayId && profile ? trackedLinks.kept(link, gatewayId, profile) : null))
  const [hasFailed, setHasFailed] = useState(false)
  useEffect(() => {
    if (isDemo || status || !gatewayId || !profile || !isOnline) return
    let left = false
    setHasFailed(false)
    void trackedLinks.status(link, gatewayId, profile).then((found) => {
      if (left) return
      setStatus(found)
      setHasFailed(found === null)
    })
    return () => {
      left = true
    }
    // Asked once each time the gateway is back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, gatewayId, profile, isOnline, isDemo])
  if (hasFailed || !profile || (isDemo && !status)) return null
  const state = status?.state ?? null
  return (
    <Menu
      title={status?.title || trackedLabel(link)}
      label={spokenTracked(link, status)}
      entries={[
        { kind: 'item', label: 'Open Link', icon: icon('safari'), onSelect: () => void Linking.openURL(url) },
        { kind: 'item', label: 'Copy Link', icon: icon('link'), onSelect: () => void Clipboard.setStringAsync(url).then(() => announce('Link copied')) }
      ]}
    >
      <View style={[styles.chip, { backgroundColor: theme.codeFill, borderColor: theme.border }]}>
        <Symbol name={state ? symbols[state] : link.kind === 'pullRequest' ? 'arrow.triangle.pull' : 'circle'} size={14} color={colorOf(state, theme)} />
        <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '500' }}>{trackedLabel(link)}</Text>
        {status && (
          <Text style={{ color: theme.secondary, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>
            {status.name}
          </Text>
        )}
      </View>
    </Menu>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: 11, minHeight: 32 }
})
