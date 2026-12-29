/** The ways in to a Bot's computer and its browser. */
import { useEffect } from 'react'
import { askSetUp } from '@/features/screen/askSetUp'
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp, useThread } from '@/model/react'
import { MediaHub } from '@/model/screen/mediaHub'
import { askAhead, type BotMachine, pressed } from '@/model/screen/setUpAsk'
import { Tally } from '@/model/watch/watch'
import { chatOnScreen, navigation, returnToChat } from '../navigation'
import { base64Of } from '../phone/base64'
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
 * Asks what `contact` has while its chat is open (`askAhead`): a press on Computer or Browser then knows
 * already, and waits for nothing.
 */
export function useAskedAhead(gateway: GatewayModel | null, contact: Contact | null | undefined, isRunning: boolean) {
  const app = useApp()
  const isBot = gateway !== null && contact?.kind === 'agent'
  const screen = isBot ? phoneHub(app).screen(gateway, contact) : null
  const browser = isBot ? phoneHub(app).browser(gateway, contact) : null
  const isOnline = gateway?.onlineLink != null
  useEffect(() => {
    if (isOnline) askAhead(isRunning, screen, browser)
  }, [screen, browser, isOnline, isRunning])
  return { screen, browser }
}

/** The chat has slid in by then. A keyboard that loads on the way holds the slide up. */
const slidMs = 450

/** A Bot's Computer and Browser, always both and looking the same set up or not (`setUpAsk.ts`); `null` for a room. */
export function useBotScreens(gateway: GatewayModel | null, contact: Contact | null | undefined): Record<BotMachine, BotScreenButton> | null {
  const app = useApp()
  const isBot = gateway !== null && contact?.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const { screen, browser } = useAskedAhead(gateway, contact, thread?.state.isRunning ?? false)
  useModel(screen)
  useModel(browser)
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
      askSetUp(gateway, contact, machine, slidMs)
    })
  }
  return {
    computer: { isWorking: isUsing(thread, (tool) => tool === 'computer_use'), press: () => press('computer') },
    browser: { isWorking: isUsing(thread, (tool) => tool.startsWith('browser')), press: () => press('browser') }
  }
}
