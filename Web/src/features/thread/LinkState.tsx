/**
 * What a link to a pull request or an issue is now (UsualUI/Thread/InlineLinkLookup.swift), and how
 * its state is drawn (`TrackedLinkChip.symbol`, `color`). Asked of the Bot's own Hermes, only once
 * the link is in sight, and again when the connection comes back.
 */
import { Circle, CircleCheck, CircleDashed, CircleDot, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, Globe } from 'lucide-react'
import { createContext, type RefObject, useContext, useEffect, useState } from 'react'
import { useInSight } from '@/features/thread/inSight'
import { useMediaSource } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'
import type { InlineLink } from '@/model/chat/inlineLink'
import { demoTrackedStatus, trackedKey, type TrackedLink, type TrackedLinkStatus, type TrackedState } from '@/model/chat/trackedLink'
import { trackedLinks } from '@/model/chat/trackedLinkStore'
import { GatewayStore } from '@/model/gateway/store'

// Signing out forgets a gateway's answers, as it may be updated before the next sign-in.
GatewayStore.onWipe((gatewayId) => trackedLinks.forget(gatewayId))

/** The links of one reply to ask about (`trackedKey`), at most `linkLookups`; `null` outside a reply, where none is asked. */
export const LookedUpLinks = createContext<ReadonlySet<string> | null>(null)

export function useLinkState(link: TrackedLink | null, element: RefObject<Element | null>): TrackedLinkStatus | null {
  const media = useMediaSource()
  const asked = useContext(LookedUpLinks)
  // The Bot that wrote the reply: the chat's, or in a room, the member's.
  const profile = media?.profile ?? null
  const gatewayId = media?.gatewayId ?? null
  const isDemo = media?.isDemo ?? false
  const online = media?.isOnline ?? false
  const key = link && asked?.has(trackedKey(link)) ? trackedKey(link) : null
  const inSight = useInSight(element)
  const [status, setStatus] = useState<TrackedLinkStatus | null>(() => (link && key && gatewayId && profile && !isDemo ? trackedLinks.kept(link, gatewayId, profile) : null))
  useEffect(() => {
    if (!link || !key || isDemo || !inSight || status || !gatewayId || !profile || !online) return
    let current = true
    void trackedLinks.status(link, gatewayId, profile).then((answer) => current && setStatus(answer))
    return () => {
      current = false
    }
    // `link` is a new object on each render; `key` says when it's another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, isDemo, inSight, status, gatewayId, profile, online])
  return isDemo && link ? demoTrackedStatus(link) : status
}

export function LinkIcon({ link, state, className }: { link: InlineLink; state: TrackedState | null; className?: string }) {
  const Icon = icon(link, state)
  return <Icon aria-hidden="true" className={cn('shrink-0', stateColor(state), className)} strokeWidth={2.2} />
}

function icon(link: InlineLink, state: TrackedState | null) {
  switch (state) {
    case null:
      return link.kind === 'pullRequest' ? GitPullRequest : link.kind === 'issue' ? CircleDot : link.kind === 'linearIssue' ? Circle : Globe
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
      return 'text-open-link'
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
