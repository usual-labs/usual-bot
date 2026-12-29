/** The ways in to a Bot's computer and its browser. */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { askSetUp } from '@/features/screen/askSetUp'
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp, useThread } from '@/model/react'
import { MediaHub } from '@/model/screen/mediaHub'
import { type BotMachine, pressed } from '@/model/screen/setUpAsk'
import { Tally } from '@/model/watch/watch'
import { chatOnScreen, navigation, returnToChat } from '../navigation'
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

export interface BotScreenButton {
  /** The Bot is using it now. */
  isWorking: boolean
  /** Shows it, or puts a question about setting it up in the Bot's box. */
  press: () => void
}

/**
 * A Bot's Computer and Browser, always both and looking the same set up or not (`setUpAsk.ts`); `null` for a
 * room. What's there is asked as its chat opens, and again when the gateway is back.
 */
export function useBotScreens(gateway: GatewayModel | null, contact: Contact | null | undefined): Record<BotMachine, BotScreenButton> | null {
  const app = useApp()
  const isBot = gateway !== null && contact?.kind === 'agent'
  const screen = useModel(isBot ? phoneHub(app).screen(gateway, contact) : null)
  const browser = useModel(isBot ? phoneHub(app).browser(gateway, contact) : null)
  const isOnline = gateway?.onlineLink != null
  useEffect(() => {
    if (!isOnline) return
    void screen?.refresh()
    void browser?.refresh()
  }, [screen, browser, isOnline])
  const thread = useThread(isBot ? contact.id : null)
  if (!isBot) return null
  const { id, name } = contact
  const press = (machine: BotMachine) => {
    const show = () => navigation.navigate(machine === 'computer' ? 'Computer' : 'Browser', { id, name })
    if ((machine === 'computer' ? screen : browser)?.isSetUp) return show()
    void pressed(phoneHub(app), gateway, contact, machine).then((does) => {
      // You left while the gateway was asked.
      if (chatOnScreen() !== id) return
      if (does === 'open') return show()
      returnToChat(id, name)
      askSetUp(gateway, contact, machine)
    })
  }
  return {
    computer: { isWorking: isUsing(thread, (tool) => tool === 'computer_use'), press: () => press('computer') },
    browser: { isWorking: isUsing(thread, (tool) => tool.startsWith('browser')), press: () => press('browser') }
  }
}

/** One of the round buttons over a chat, as big as the name's pill is tall. */
export function HeaderButton({ symbol, label, isInUse = false, disabled = false, tone, onPress }: { symbol: string; label: string; /** The Bot is using it now. */ isInUse?: boolean; disabled?: boolean; tone?: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} accessibilityValue={isInUse ? { text: 'In use' } : undefined} style={styles.button}>
      {({ pressed: isPressed }) => (
        <>
          <PillGlass />
          <View style={(isPressed || disabled) && styles.faint}>
            <Symbol name={symbol} size={20} color={tone ?? theme.ink} />
          </View>
          {isInUse && <View style={[styles.dot, { backgroundColor: theme.online }]} />}
        </>
      )}
    </Pressable>
  )
}

/** What a pill over a chat is made of. Behind its words, not around them: glass recolours what it holds. */
export function PillGlass() {
  const theme = useTheme()
  return <GlassView style={[styles.glass, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} pointerEvents="none" />
}

export const headerButton = { size: 44, gap: 8 }

const styles = StyleSheet.create({
  button: { width: headerButton.size, height: headerButton.size, alignItems: 'center', justifyContent: 'center' },
  glass: { ...StyleSheet.absoluteFill, borderRadius: headerButton.size / 2 },
  faint: { opacity: 0.5 },
  dot: { position: 'absolute', right: 5, bottom: 5, width: 9, height: 9, borderRadius: 5 }
})
