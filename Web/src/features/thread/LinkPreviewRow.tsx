/**
 * Port of UsualUI/Thread/LinkPreviews.swift's `LinkPreviewRow` and `LinkPreviewCard`, and
 * TrackedLinkChip.swift: cards for the web pages a reply links to, under it, with each page's
 * title, site and icon (fetched by our server: linkPreviews.ts). Settings › General can turn them
 * off. A GitHub pull request or Linear issue gets a chip with its state instead, even with cards
 * off, since the Bot's own Hermes looks it up.
 */
import { Circle, CircleCheck, CircleDashed, CircleDot, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, Link2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { LinkPreviewInfo } from '@shared/linkPreview'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useInSight } from '@/features/thread/inSight'
import { demoPreview, foundLinks, keptPreview, loadPreview, readableURL, siteOf } from '@/features/thread/linkPreviews'
import { useMediaSource } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'
import { GatewayStore } from '@/model/gateway/store'
import { demoTrackedStatus, spokenTracked, type TrackedLink, type TrackedLinkStatus, type TrackedState, trackedLabel } from '@/model/chat/trackedLink'
import { trackedLinks } from '@/model/chat/trackedLinkStore'
import type { WebSource } from '@/model/chat/webSources'

// Signing out forgets a gateway's answers, as it may be updated before the next sign-in.
GatewayStore.onWipe((gatewayId) => trackedLinks.forget(gatewayId))

const noSources: readonly WebSource[] = []

export function LinkPreviewRow({ text, excluding = noSources }: { text: string; excluding?: readonly WebSource[] }) {
  const preferences = useChatPreferences()
  const found = foundLinks(text, new Set(excluding.map((source) => source.url)))
  const pages = preferences.showsLinkPreviews ? found.pages : []
  if (pages.length === 0 && found.tracked.length === 0) return null
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1.5">
      {found.tracked.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {found.tracked.map((item) => (
            <TrackedLinkChip key={item.url} url={item.url} link={item.link} fallsBackToCard={preferences.showsLinkPreviews} />
          ))}
        </div>
      )}
      {pages.map((url) => (
        <LinkPreviewCard key={url} url={url} />
      ))}
    </div>
  )
}

/** One page: shown at once with its address, and its title and icon once they've loaded. Offline, or where the page won't say, the address stays. */
function LinkPreviewCard({ url }: { url: string }) {
  const media = useMediaSource()
  const isDemo = media?.isDemo ?? false
  const online = media?.isOnline ?? true
  const [preview, setPreview] = useState<LinkPreviewInfo | null>(() => (isDemo ? demoPreview(url) : keptPreview(url)))
  const site = siteOf(url)

  // Tried again when the connection comes back, as a widget is.
  useEffect(() => {
    if (isDemo || preview) return
    let current = true
    void loadPreview(url).then((loaded) => {
      if (current && loaded) setPreview(loaded)
    })
    return () => {
      current = false
    }
  }, [url, isDemo, online, preview])

  const title = preview?.title ?? null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${title ?? site}, ${site}`}
      aria-description="Opens the page"
      className="flex w-[380px] max-w-full min-w-0 items-center gap-2.5 rounded-[12px] border border-border bg-code-fill p-2 outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-border/50">
        {preview?.icon ? <img src={preview.icon} alt="" className="size-full object-cover" /> : <Link2 className="size-4 text-secondary-ink" />}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[13px] font-medium text-ink">{title ?? site}</span>
        <span className="truncate text-[11.5px] text-secondary-ink">{title === null ? readableURL(url) : site}</span>
      </span>
    </a>
  )
}

/**
 * A pull request or issue, as a chip with its live state: "PR #128 Merged", "DOC-42 In Progress",
 * the title on hover, or on touch and hold with Open and Copy. Asks only once it's in sight. Where
 * the state can't be told (offline, an older Hermes, no access) the link shows as the other links
 * do: a page card when link previews are on, else only in the reply's words.
 */
function TrackedLinkChip({ url, link, fallsBackToCard }: { url: string; link: TrackedLink; fallsBackToCard: boolean }) {
  const media = useMediaSource()
  // The Bot that wrote the reply: the chat's, or in a room, the member's.
  const profile = media?.profile ?? null
  const gatewayId = media?.gatewayId ?? null
  const isDemo = media?.isDemo ?? false
  const online = media?.isOnline ?? false
  const box = useRef<HTMLSpanElement>(null)
  const inSight = useInSight(box)
  const [answer, setAnswer] = useState<{ status: TrackedLinkStatus | null; failed: boolean }>(() => {
    if (isDemo) {
      const status = demoTrackedStatus(link)
      return { status, failed: status === null }
    }
    return { status: gatewayId && profile ? trackedLinks.kept(link, gatewayId, profile) : null, failed: false }
  })

  useEffect(() => {
    if (isDemo || !inSight || answer.status || answer.failed || !gatewayId || !profile || !online) return
    let current = true
    void trackedLinks.status(link, gatewayId, profile).then((status) => {
      if (current) setAnswer({ status, failed: status === null })
    })
    return () => {
      current = false
    }
  }, [isDemo, inSight, answer, gatewayId, profile, online, link])

  // Back online, a link that couldn't be told is asked again.
  useEffect(() => {
    if (online) setAnswer((value) => (value.failed && !isDemo ? { status: null, failed: false } : value))
  }, [online, isDemo])

  if (answer.failed || !gatewayId || !profile) return fallsBackToCard ? <LinkPreviewCard url={url} /> : null
  const status = answer.status
  const Icon = stateIcon(status?.state ?? null, link)
  const title = status?.title ? status.title : null
  const copy = () => void navigator.clipboard?.writeText(url).catch(() => undefined)
  return (
    <span ref={box} className="inline-flex">
      <ContextMenu>
        <Tooltip>
          <ContextMenuTrigger asChild>
            <TooltipTrigger asChild>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={spokenTracked(link, status)}
                aria-description="Opens the link"
                // Touch and hold opens this chip's menu, not the message's around it as well.
                onPointerDown={(event) => {
                  if (event.pointerType !== 'mouse') event.stopPropagation()
                }}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-code-fill px-2.5 py-1 text-[12.5px] whitespace-nowrap outline-none select-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 [-webkit-touch-callout:none]"
              >
                <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', stateColor(status?.state ?? null))} strokeWidth={2.4} />
                <span className="font-medium text-ink">{trackedLabel(link)}</span>
                {status && <span className="truncate text-secondary-ink">{status.name}</span>}
              </a>
            </TooltipTrigger>
          </ContextMenuTrigger>
          <TooltipContent side="bottom" className="max-w-[320px]">
            {title ?? readableURL(url)}
          </TooltipContent>
        </Tooltip>
        <ContextMenuContent className="max-w-[300px] min-w-52 bg-floating shadow-float">
          <ContextMenuLabel className="text-[12px] font-normal whitespace-normal text-secondary-ink">{title ?? trackedLabel(link)}</ContextMenuLabel>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => window.open(url, '_blank', 'noopener,noreferrer')}>Open Link</ContextMenuItem>
          <ContextMenuItem onSelect={copy}>Copy Link</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </span>
  )
}

function stateIcon(state: TrackedState | null, link: TrackedLink) {
  switch (state) {
    case null:
      return link.kind === 'pullRequest' ? GitPullRequest : Circle
    case 'open':
      return GitPullRequest
    case 'draft':
      return GitPullRequestDraft
    case 'closed':
      return GitPullRequestClosed
    case 'merged':
      return GitMerge
    case 'triage':
    case 'unstarted':
      return Circle
    case 'backlog':
      return CircleDashed
    case 'started':
      return CircleDot
    case 'completed':
      return CircleCheck
    case 'canceled':
      return CircleX
  }
}

/** As GitHub and Linear colour them, in the app's own shades. */
function stateColor(state: TrackedState | null): string {
  switch (state) {
    case 'open':
      return 'text-online'
    case 'merged':
    case 'completed':
      return 'text-merged'
    case 'closed':
      return 'text-danger'
    case 'started':
      return 'text-update-dot'
    default:
      return 'text-secondary-ink'
  }
}
