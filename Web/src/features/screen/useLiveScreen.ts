/** The Bot's screen in its chat, for both apps' cards (`liveScreen.ts`). Draws nothing. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { page } from '@/lib/page'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { isOfNewestReply, liveScreenMs, liveScreenOf, screenInUse } from '@/model/screen/liveScreen'
import type { MediaHub } from '@/model/screen/mediaHub'
import { type ScreenStill, screenStill } from '@/model/screen/screenStill'
import type { BotMachine } from '@/model/screen/setUpAsk'
import { useLabs } from '@/model/settings/labs'

function useScreens(hub: MediaHub, gateway: GatewayModel, contact: Contact) {
  return useMemo(() => {
    const screen = hub.screen(gateway, contact)
    return { screen, still: screenStill(screen, () => gateway.onlineLink), browser: hub.browser(gateway, contact), glimpse: hub.glimpse(gateway, contact) }
  }, [hub, gateway, contact])
}

/**
 * Whose screen the chat ends with now, or `null`. The chat asks here, so it's drawn again only when that
 * changes and not with every picture.
 */
export function useLiveScreen(hub: MediaHub, gateway: GatewayModel, contact: Contact, thread: ChatThread): BotMachine | null {
  const isOn = useLabs().liveScreen
  const { screen, still, browser, glimpse } = useScreens(hub, gateway, contact)
  const { state } = thread
  const used = isOn ? screenInUse(state) : null
  const ask = isOn ? thread.computerAsk : null
  const machine = used?.machine ?? null
  const subscribe = useCallback(
    (changed: () => void) => {
      const stops = [screen, still, browser, glimpse].map((model) => model.subscribe(changed))
      return () => stops.forEach((stop) => stop())
    },
    [screen, still, browser, glimpse]
  )
  const shown = useSyncExternalStore(subscribe, () => liveScreenOf({ ask, used: machine, still, browser, glimpse, isWatched: isOn && isOfNewestReply(state, glimpse.step) }))
  // Hermes can turn the computer on for the reply, and says so to nobody: each step asks until it's there.
  const step = used?.step ?? null
  const isOnline = gateway.linkState.isOnline
  useEffect(() => {
    if (step === null || !isOnline) return
    if (browser.isSetUp === null) void browser.refresh()
    if (!still.offersHandoff) void still.refreshWithStill()
  }, [step, isOnline, still, browser])
  // A browser of Hermes's own opens some time into the step, and says so to nobody: it's looked for until it's
  // there. Then the picture is this reply's, to its end and after.
  const browses = machine === 'browser' ? step : null
  useEffect(() => {
    if (browses === null || (!isOnline && !gateway.isDemo) || glimpse.step === browses) return
    const isSameReply = isOfNewestReply(thread.state, glimpse.step)
    const found = () => {
      if (!browser.isAvailable && !isSameReply && !(browser.showsChats && browser.isOpen && !still.offersHandoff)) return false
      glimpse.watchFor(browses, isSameReply)
      return true
    }
    if (browser.isAvailable || isSameReply) return void found()
    let isWanted = true
    let next: ReturnType<typeof setTimeout> | undefined
    const look = async () => {
      await browser.refresh()
      // A plugin that can't show it is asked once.
      if (isWanted && !found() && browser.showsChats) next = setTimeout(() => void look(), liveScreenMs)
    }
    void look()
    return () => {
      isWanted = false
      clearTimeout(next)
    }
  }, [browses, isOnline, gateway, thread, still, browser, glimpse])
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
  /** There's more to see in the full view: not once a browser of Hermes's own closed with the reply. */
  opens: boolean
  /** Puts the last page away, once the reply is done. */
  hide: (() => void) | null
}

const isVisible = () => page.isVisible

/** The card's picture, kept fresh while the card is in sight and the app is on screen. */
export function useLivePicture(hub: MediaHub, gateway: GatewayModel, contact: Contact, thread: ChatThread, machine: BotMachine, isInSight: boolean): LivePicture {
  const { still, browser, glimpse } = useScreens(hub, gateway, contact)
  useModel(still)
  useModel(glimpse)
  const isOnPage = useSyncExternalStore(page.onVisibility, isVisible)
  const isOver = machine === 'browser' && !thread.state.isRunning
  const watches = !isOver && isInSight && isOnPage && (gateway.linkState.isOnline || gateway.isDemo)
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
  if (machine === 'computer') return { picture: still.still, isCurrent: watches && still.isCurrent, note: still.note, title: null, opens: true, hide: null }
  const { connection, frame, page: open } = glimpse
  const title = open?.title ?? null
  // Not faded: it's the last there was, and meant to be read.
  if (isOver) return { picture: frame, isCurrent: true, note: 'Last page', title, opens: browser.isAvailable, hide: () => glimpse.forget() }
  const note = connection.kind === 'waiting' ? 'Browser closed' : connection.kind === 'failed' ? 'No connection to the browser' : frame === null ? 'No picture yet' : null
  return { picture: frame, isCurrent: connection.kind === 'live', note, title, opens: true, hide: null }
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
