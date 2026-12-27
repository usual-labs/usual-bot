/** The ways in to a Bot's computer and its browser, shown only for a Bot that has them. */
import { useEffect } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { MediaHub } from '@/model/screen/mediaHub'
import { Tally } from '@/model/watch/watch'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openScreenSocket } from './screenPage'

const hubs = new WeakMap<AppModel, MediaHub>()
/** What the browser's pictures cost on the way in. */
export const pictures = new Tally('browser.pictures', 5_000)

/** A picture's bytes as an address the phone's image view takes: it has no `createObjectURL` for bytes. */
function pictureAddress(bytes: Uint8Array): string {
  const from = performance.now()
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  const address = `data:image/${bytes[0] === 0x89 ? 'png' : 'jpeg'};base64,${btoa(binary)}`
  pictures.add('came')
  pictures.add('kb', Math.round(bytes.length / 1024))
  pictures.most('make_ms', Math.round(performance.now() - from))
  return address
}

export function phoneHub(app: AppModel): MediaHub {
  let hub = hubs.get(app)
  if (!hub) hubs.set(app, (hub = new MediaHub(app, { makeSocket: openScreenSocket, makeImage: pictureAddress })))
  return hub
}

/** Asks whether this Bot has either, once per opened chat and again when the gateway is back. */
export function useBotScreens(gateway: GatewayModel | null, contact: Contact | null | undefined) {
  const app = useApp()
  const canHave = gateway !== null && contact != null && !gateway.isDemo
  const screen = useModel(canHave ? phoneHub(app).screen(gateway, contact) : null)
  const browser = useModel(canHave ? phoneHub(app).browser(gateway, contact) : null)
  const isOnline = gateway?.onlineLink != null
  useEffect(() => {
    if (!isOnline) return
    void screen?.refresh()
    void browser?.refresh()
  }, [screen, browser, isOnline])
  return { hasComputer: screen?.hasScreen === true, hasBrowser: browser?.isAvailable === true }
}

export function HeaderButton({ symbol, label, onPress }: { symbol: string; label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={styles.button}>
      <Symbol name={symbol} size={22} color={theme.ink} />
    </Pressable>
  )
}

const styles = StyleSheet.create({ button: { minWidth: 38, minHeight: 36, alignItems: 'center', justifyContent: 'center' } })
