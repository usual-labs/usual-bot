/**
 * Port of UsualUI/Thread/TrackedLinkChip.swift: under a message, a chip with its state for each
 * GitHub pull request and Linear issue it links to, which the Bot's own Hermes looks up.
 */
import { Circle, CircleCheck, CircleDashed, CircleDot, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useInSight } from '@/features/thread/inSight'
import { useMediaSource } from '@/features/thread/mediaSource'
import { readableURL, trackedIn } from '@/features/thread/replyLinks'
import { cn } from '@/lib/utils'
import { GatewayStore } from '@/model/gateway/store'
import { demoTrackedStatus, spokenTracked, type TrackedLink, type TrackedLinkStatus, type TrackedState, trackedLabel } from '@/model/chat/trackedLink'
import { trackedLinks } from '@/model/chat/trackedLinkStore'

// Signing out forgets a gateway's answers, as it may be updated before the next sign-in.
GatewayStore.onWipe((gatewayId) => trackedLinks.forget(gatewayId))

export function TrackedLinkRow({ text }: { text: string }) {
  const links = trackedIn(text)
  if (links.length === 0) return null
  return (
    <div className="flex max-w-full min-w-0 flex-wrap gap-1.5">
      {links.map((item) => (
        <TrackedLinkChip key={item.url} url={item.url} link={item.link} />
      ))}
    </div>
  )
}

/**
 * A pull request or issue, as a chip with its live state: "PR #128 Merged", "DOC-42 In Progress",
 * the title on hover, or on touch and hold with Open and Copy. Asks only once it's in sight. Where
 * the state can't be told (an older Hermes, no access) there's no chip, only the link in the
 * reply's words.
 */
function TrackedLinkChip({ url, link }: { url: string; link: TrackedLink }) {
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

  if (answer.failed || !gatewayId || !profile) return null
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
