/** The Bot's screen in its chat, for both apps' cards (`liveScreen.ts`). Draws nothing. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { page } from '@/lib/page'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { liveScreenMs, liveScreenOf, screenInUse } from '@/model/screen/liveScreen'
import type { MediaHub } from '@/model/screen/mediaHub'
import { type ScreenStill, screenStill } from '@/model/screen/screenStill'
import type { BotMachine } from '@/model/screen/setUpAsk'
import { useLabs } from '@/model/settings/labs'

function useScreens(hub: MediaHub, gateway: GatewayModel, contact: Contact) {
  return useMemo(() => {
    const screen = hub.screen(gateway, contact)
    return { screen, still: screenStill(screen, () => gateway.onlineLink), browser: hub.browser(gateway, contact) }
  }, [hub, gateway, contact])
}

/**
 * Whose screen the chat ends with now, or `null`. The chat asks here, so it's drawn again only when that
 * changes and not with every picture.
 */
export function useLiveScreen(hub: MediaHub, gateway: GatewayModel, contact: Contact, thread: ChatThread): BotMachine | null {
  const isOn = useLabs().liveScreen
  const { screen, still, browser } = useScreens(hub, gateway, contact)
  const used = isOn ? screenInUse(thread.state) : null
  const ask = isOn ? thread.computerAsk : null
  const machine = used?.machine ?? null
  const subscribe = useCallback(
    (changed: () => void) => {
      const stops = [screen, still, browser].map((model) => model.subscribe(changed))
      return () => stops.forEach((stop) => stop())
    },
    [screen, still, browser]
  )
  const shown = useSyncExternalStore(subscribe, () => liveScreenOf({ ask, used: machine, still, browser }))
  // Hermes can turn the computer on for the reply, and says so to nobody: each step asks until it's there.
  const step = used?.step ?? null
  const isOnline = gateway.linkState.isOnline
  useEffect(() => {
    if (step === null || !isOnline) return
    if (browser.isSetUp === null) void browser.refresh()
    if (!still.offersHandoff) void still.refreshWithStill()
  }, [step, isOnline, still, browser])
  return shown
}

export interface LivePicture {
  /** An image address; `null` before the first. */
  picture: string | null
  /** The picture is as it is now, not from a while ago. */
  isCurrent: boolean
  /** What to say over it. */
  note: string | null
  /** The browser's open page. */
  title: string | null
}

const isVisible = () => page.isVisible

/** The card's picture, kept fresh while the card is in sight and the app is on screen. */
export function useLivePicture(hub: MediaHub, gateway: GatewayModel, contact: Contact, machine: BotMachine, isInSight: boolean): LivePicture {
  const { still } = useScreens(hub, gateway, contact)
  const glimpse = useMemo(() => hub.glimpse(gateway, contact), [hub, gateway, contact])
  useModel(still)
  useModel(glimpse)
  const isOnPage = useSyncExternalStore(page.onVisibility, isVisible)
  const watches = isInSight && isOnPage && (gateway.linkState.isOnline || gateway.isDemo)
  useEffect(() => {
    if (!watches) return
    if (machine === 'computer') {
      still.shown(true, liveScreenMs)
      return () => still.shown(false, liveScreenMs)
    }
    let isWanted = true
    // Where the plugin answers comes first.
    void (glimpse.hasPlugin === null ? glimpse.refresh() : Promise.resolve()).then(() => {
      if (isWanted) glimpse.connect()
    })
    return () => {
      isWanted = false
      glimpse.disconnect()
    }
  }, [watches, machine, still, glimpse])
  if (machine === 'computer') return { picture: still.still, isCurrent: watches && still.isCurrent, note: still.note, title: null }
  const { connection, frame, page: open } = glimpse
  const note = connection.kind === 'waiting' ? 'Browser closed' : connection.kind === 'failed' ? 'No connection to the browser' : frame === null ? 'No picture yet' : null
  return { picture: frame, isCurrent: connection.kind === 'live', note, title: open?.title ?? null }
}

/** What the card's I'm Done does: gives control back if you have it, then tells the Bot to carry on. A hand back that fails sends nothing, as the Bot couldn't use its computer yet. */
export function useFinishAsk(still: ScreenStill, thread: ChatThread): { isFinishing: boolean; finish: () => Promise<void> } {
  const [isFinishing, setFinishing] = useState(false)
  const { screen } = still
  const finish = async () => {
    setFinishing(true)
    try {
      if (screen.isYours) await screen.handBack()
      if (!screen.isYours) thread.finishComputerAsk()
    } finally {
      setFinishing(false)
    }
  }
  return { isFinishing, finish }
}

export function useStill(hub: MediaHub, gateway: GatewayModel, contact: Contact): ScreenStill {
  return useScreens(hub, gateway, contact).still
}
