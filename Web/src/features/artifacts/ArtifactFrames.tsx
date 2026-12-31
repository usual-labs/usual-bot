/**
 * An artifact's page running in its tab: a sandboxed frame of its own (`shared/artifactFrame.ts`) that fills the
 * tab and scrolls itself.
 */
import { useEffect } from 'react'
import { artifactFrameAddress, type ArtifactFrameMessage, type ArtifactPageMessage, artifactThemeCSS } from '@shared/artifactFrame'
import { widgetSandbox } from '@shared/widgetFrame'
import { type SwappedPage, usePageSwap } from '@/features/artifacts/usePageSwap'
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

const themeCSS = () => artifactThemeCSS({ ...widgetTheme(), fontSize: 14, background: getComputedStyle(document.documentElement).getPropertyValue('--pane').trim() })

/** `page` is running. */
export function ArtifactFrames({ page, name, canSend }: { page: ArtifactPage; name: string; canSend: boolean }) {
  const html = page.phase.kind === 'running' ? page.phase.html : ''
  const pages = usePageSwap<Shown>({ key: page.frameKey, html, address: artifactFrameAddress(page.sites) })
  return pages.map(({ page: shown, ...swap }) => <Frame key={shown.key} shown={shown} page={page} name={name} canSend={canSend} {...swap} />)
}

function Frame({ shown, page, name, canSend, isNewest, isVisible, ready }: Omit<SwappedPage<Shown>, 'page'> & { shown: Shown; page: ArtifactPage; name: string; canSend: boolean }) {
  const appearance = useResolvedAppearance()
  const frame = usePageFrame<ArtifactFrameMessage, ArtifactPageMessage>(shown.html, {
    init: () => ({ type: 'usualbot:init', html: shown.html, css: themeCSS(), canSend, maxLength: widgetMaxLength }),
    begin: (say) => isNewest && page.begin(say),
    receive: (message) => {
      // The one before counts its questions from 1 too.
      if (!isNewest) return
      if (message.type === 'loaded' || message.type === 'failed') ready()
      page.receive(message)
    }
  })

  const { say } = frame
  useEffect(() => say({ type: 'theme', css: themeCSS() }), [say, appearance])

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
