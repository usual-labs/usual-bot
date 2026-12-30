/**
 * An artifact's page running in its tab: a sandboxed frame of its own (`shared/artifactFrame.ts`) that fills the
 * tab and scrolls itself. When its Bot writes the page again, the one before stays up until the new one is
 * there, so nothing blinks.
 */
import { useEffect, useState } from 'react'
import { artifactFrameAddress, type ArtifactFrameMessage, type ArtifactPageMessage, artifactThemeCSS } from '@shared/artifactFrame'
import { widgetSandbox } from '@shared/widgetFrame'
import { usePageFrame } from '@/features/thread/pageFrame'
import { widgetTheme } from '@/features/thread/InlineWidget'
import { cn } from '@/lib/utils'
import type { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import { widgetMaxLength } from '@/model/chat/widgetIntent'
import { useResolvedAppearance } from '@/theme/appearance'

interface Shown {
  key: string
  html: string
  address: string
}

/** A page that waits for a slow site takes its place after this long all the same. */
const longestWaitMs = 4_000

const themeCSS = () => artifactThemeCSS({ ...widgetTheme(), fontSize: 14, background: getComputedStyle(document.documentElement).getPropertyValue('--pane').trim() })

/** `page` is running. */
export function ArtifactFrames({ page, name, canSend }: { page: ArtifactPage; name: string; canSend: boolean }) {
  const html = page.phase.kind === 'running' ? page.phase.html : ''
  const now: Shown = { key: page.frameKey, html, address: artifactFrameAddress(page.sites) }
  const [newest, setNewest] = useState(now)
  const [before, setBefore] = useState<Shown | null>(null)
  const [ready, setReady] = useState<string | null>(null)
  if (newest.key !== now.key) {
    setBefore(ready === newest.key ? newest : before)
    setNewest(now)
  }
  const isReady = ready === now.key
  if (isReady && before) setBefore(null)
  return (
    <>
      {[...(before && !isReady ? [before] : []), now].map((shown) => (
        <Frame key={shown.key} shown={shown} page={page} name={name} canSend={canSend} isNewest={shown.key === now.key} isVisible={shown.key === now.key ? isReady || !before : true} onReady={() => setReady(shown.key)} />
      ))}
    </>
  )
}

function Frame({ shown, page, name, canSend, isNewest, isVisible, onReady }: { shown: Shown; page: ArtifactPage; name: string; canSend: boolean; isNewest: boolean; isVisible: boolean; onReady: () => void }) {
  const appearance = useResolvedAppearance()
  const frame = usePageFrame<ArtifactFrameMessage, ArtifactPageMessage>(shown.html, {
    init: () => ({ type: 'usualbot:init', html: shown.html, css: themeCSS(), canSend, maxLength: widgetMaxLength }),
    begin: (say) => isNewest && page.begin(say),
    receive: (message) => {
      // The one before counts its questions from 1 too.
      if (!isNewest) return
      if (message.type === 'loaded' || message.type === 'failed') onReady()
      page.receive(message)
    }
  })

  const { say } = frame
  useEffect(() => say({ type: 'theme', css: themeCSS() }), [say, appearance])

  useEffect(() => {
    if (isVisible) return
    const wait = setTimeout(onReady, longestWaitMs)
    return () => clearTimeout(wait)
    // Counted from when it began to load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible])

  return (
    <iframe
      key={frame.key}
      ref={frame.ref}
      title={name}
      src={shown.address}
      sandbox={widgetSandbox}
      allow=""
      referrerPolicy="no-referrer"
      inert={!isNewest}
      className={cn('absolute inset-0 size-full border-0 bg-transparent', !isVisible && 'invisible')}
    />
  )
}
