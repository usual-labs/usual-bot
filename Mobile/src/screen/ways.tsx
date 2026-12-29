/** The ways in to a Bot's computer and its browser, shown only for a Bot that has them. */
import { useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp, useThread } from '@/model/react'
import { MediaHub } from '@/model/screen/mediaHub'
import { Tally } from '@/model/watch/watch'
import { base64Of } from '../phone/base64'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openScreenSocket } from './screenPage'

const hubs = new WeakMap<AppModel, MediaHub>()
/** What the browser's pictures cost on the way in. */
export const pictures = new Tally('browser.pictures', 5_000)

/** A picture's bytes as an address the phone's image view takes: it has no `createObjectURL` for bytes. */
function pictureAddress(bytes: Uint8Array): string {
  const from = performance.now()
  const address = `data:image/${bytes[0] === 0x89 ? 'png' : 'jpeg'};base64,${base64Of(bytes)}`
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

/** The reply that's running uses such a tool right now. */
function isUsing(thread: ChatThread | null, test: (tool: string) => boolean): boolean {
  const last = thread?.state.isRunning ? thread.state.items.at(-1)?.content : undefined
  return last?.kind === 'activity' && last.steps.some((step) => step.state === 'running' && test(step.name))
}

/** Whether this Bot has a computer or a browser to watch, and is using it. Asked as its chat opens, and again when the gateway is back. */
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
  const thread = useThread(contact?.id)
  return {
    computer: screen?.hasScreen ? { isWorking: isUsing(thread, (tool) => tool === 'computer_use') } : null,
    browser: browser?.isAvailable ? { isWorking: isUsing(thread, (tool) => tool.startsWith('browser')) } : null
  }
}

export function HeaderButton({ symbol, label, isInUse = false, onPress }: { symbol: string; label: string; /** The Bot is using it now. */ isInUse?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={isInUse ? { text: 'In use' } : undefined} hitSlop={6} style={styles.button}>
      <Symbol name={symbol} size={22} color={theme.ink} />
      {isInUse && <View style={[styles.dot, { backgroundColor: theme.online }]} />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: { minWidth: 38, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', right: 4, bottom: 3, width: 9, height: 9, borderRadius: 5 }
})
