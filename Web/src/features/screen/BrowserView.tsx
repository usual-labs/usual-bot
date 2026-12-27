/**
 * Port of UsualUI/Screen/BrowserView.swift.
 *
 * A Bot's browser, live and watch only: the tab it has open along the top, the page below, scaled
 * to fit. On a phone, pinch to zoom in on it (the page's own zoom). Frames stop being drawn while
 * the page is out of sight.
 */
import { useEffect } from 'react'
import { Failed, OverlayButton, Overlay, ScreenBar, Stage, StatusPill, Working, type PillTone } from '@/features/screen/ScreenParts'
import type { Contact } from '@/model/contact'
import { isUsingTool } from '@/model/terminal/botCommands'
import { BrowserPictureKeys, type BotBrowser } from '@/model/screen/botBrowser'
import type { CallThread } from '@/model/voice/callThread'

/** Settings › Browser changed the picture in this page (a `storage` event says so only to other pages). */
export const browserPictureChanged = 'usualbot:browser-picture'

/** A window of its own opens before anything asked the gateway where its plugin answers: that comes first. */
async function watch(browser: BotBrowser, isWanted = () => true) {
  if (browser.hasPlugin === null) await browser.refresh()
  if (isWanted()) browser.connect()
}

export function BrowserView({ contact, browser, thread, isOnline, onClose }: { contact: Contact; browser: BotBrowser; thread: CallThread | null; isOnline: boolean; onClose?: () => void }) {
  const name = contact.name
  const { connection, page, frame } = browser

  useEffect(() => {
    let isOpen = true
    if (browser.connection.kind === 'idle') void watch(browser, () => isOpen)
    return () => {
      isOpen = false
      browser.disconnect()
    }
  }, [browser])

  // Each frame was decoded and drawn, in a page nobody could see.
  useEffect(() => {
    const seen = () => browser.setSeen(document.visibilityState === 'visible')
    seen()
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [browser])

  // The gateway is back: pick the page up again.
  useEffect(() => {
    if (isOnline && browser.connection.kind === 'failed') void watch(browser)
  }, [isOnline, browser])

  // A new picture quality or density in Settings: the feed takes it when it opens again.
  useEffect(() => {
    const reopen = () => {
      if (browser.connection.kind !== 'idle') browser.connect()
    }
    const stored = (event: StorageEvent) => {
      if (event.key === BrowserPictureKeys.quality || event.key === BrowserPictureKeys.density) reopen()
    }
    window.addEventListener('storage', stored)
    window.addEventListener(browserPictureChanged, reopen)
    return () => {
      window.removeEventListener('storage', stored)
      window.removeEventListener(browserPictureChanged, reopen)
    }
  }, [browser])

  const browsing = thread !== null && isUsingTool(thread.items, thread.isRunning, (tool) => tool.startsWith('browser'))
  const pill: [string, PillTone] =
    connection.kind === 'live' ? (browsing ? [`${name} is browsing`, 'online'] : ['Watching', 'secondary']) : connection.kind === 'waiting' ? ['Browser closed', 'secondary'] : ['Not connected', 'secondary']
  const lines = isOnline ? [] : ['Offline. The page may be out of date.']

  return (
    <div className="flex h-full flex-col bg-window">
      <ScreenBar title={`${name}’s Browser`} onClose={onClose} closeLabel="Close Browser" lines={lines}>
        <StatusPill text={pill[0]} tone={pill[1]} />
        {page && connection.kind === 'live' && (
          <div className="flex min-w-0 flex-col" aria-label={`Open tab: ${[page.title, page.url].filter(Boolean).join(', ')}`} role="group">
            {page.title && <span className="truncate text-[13px] font-medium text-ink">{page.title}</span>}
            {page.url && <span className="truncate text-[12px] text-secondary-ink select-text">{page.url}</span>}
          </div>
        )}
      </ScreenBar>
      <Stage overlay={<BrowserOverlay browser={browser} name={name} isOnline={isOnline} />}>
        {frame && (
          <img
            src={frame}
            alt={`${name}’s browser`}
            draggable={false}
            className={`absolute inset-0 m-auto max-h-full max-w-full touch-pinch-zoom object-contain ${connection.kind === 'live' ? '' : 'opacity-40'}`}
          />
        )}
      </Stage>
    </div>
  )
}

function BrowserOverlay({ browser, name, isOnline }: { browser: BotBrowser; name: string; isOnline: boolean }) {
  const { connection } = browser
  switch (connection.kind) {
    case 'connecting':
      return <Working text="Connecting to the browser…" />
    case 'waiting':
      return (
        <Overlay>
          <p className="text-[15px] font-semibold">{name}’s browser isn’t open</p>
          <p className="opacity-75">It shows here when {name} browses the web.</p>
        </Overlay>
      )
    case 'live':
      return browser.frame ? null : <Working text="Loading the page…" />
    case 'failed':
      return <Failed message={connection.message} onRetry={() => void watch(browser)} disabled={!isOnline} />
    case 'idle':
      return (
        <Overlay round>
          <OverlayButton onClick={() => browser.connect()} disabled={!isOnline}>
            Watch
          </OverlayButton>
        </Overlay>
      )
  }
}
