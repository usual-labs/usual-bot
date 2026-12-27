/**
 * Port of UsualUI/Thread/InlineLinkText+Mac.swift and LinkHoverCard+Mac.swift: a link in a reply, as
 * an icon for its kind and a short label, with a card over it that says where it goes when the label
 * doesn't. A link that isn't a web address keeps its words.
 */
import { type ReactNode, useRef } from 'react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { useShell } from '@/features/shell/ShellContext'
import { LinkIcon, useLinkState } from '@/features/thread/LinkState'
import { breakableLabel, hidesAddress, type InlineLink, inlineLink, linkCardPlace, linkCardState, linkCardTitle, linkSpoken } from '@/model/chat/inlineLink'
import type { TrackedLinkStatus } from '@/model/chat/trackedLink'

/** A link's words when it's only words; `null` when the reply dressed them up (bold, code), which stay as they are. */
function plainWords(children: ReactNode): string | null {
  if (typeof children === 'string') return children
  if (Array.isArray(children) && children.every((child) => typeof child === 'string')) return children.join('')
  return null
}

export function ReplyLink({ href, children }: { href: string; children?: ReactNode }) {
  const words = plainWords(children)
  const link = inlineLink(href, words ?? '…')
  if (!link)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    )
  return <LabelledLink href={href} link={link} words={words} written={children} />
}

function LabelledLink({ href, link, words, written }: { href: string; link: InlineLink; words: string | null; written: ReactNode }) {
  const { isPhone } = useShell()
  const element = useRef<HTMLAnchorElement>(null)
  const status = useLinkState(link.tracked, element)
  const label = words === null ? written : link.label === words ? words : breakableLabel(link.label)
  const spoken = linkSpoken(link, status)
  const anchor = (
    <a
      ref={element}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      // Copy and Find read what the reply wrote (findMarks.ts, selectionText).
      data-written={words !== null && link.label !== words ? words : undefined}
      className="reply-link"
    >
      {/* The icon never ends a line apart from its label. */}
      <span className="whitespace-nowrap">
        <LinkIcon link={link} state={status?.state ?? null} className="mr-[3px] inline size-[0.86em] align-[-0.08em]" />
        {'\u2060'}
      </span>
      {spoken && <span className="sr-only">{spoken} </span>}
      <span>{label}</span>
    </a>
  )
  // Touch has no pointer to rest: a tap opens it, and touch and hold has Open Link and Copy Link.
  if (isPhone || words === null || !hidesAddress(link, href)) return anchor
  return (
    <HoverCard openDelay={500} closeDelay={120}>
      <HoverCardTrigger asChild>{anchor}</HoverCardTrigger>
      <HoverCardContent side="top" align="start" sideOffset={6} collisionPadding={8} className="w-[300px] rounded-[10px] bg-floating p-0 shadow-float">
        <LinkCard href={href} link={link} status={status} />
      </HoverCardContent>
    </HoverCard>
  )
}

/** A pull request's state, title and repository; a page's site and full address. Nothing is fetched for a page. */
function LinkCard({ href, link, status }: { href: string; link: InlineLink; status: TrackedLinkStatus | null }) {
  const title = linkCardTitle(link, status, href)
  const place = linkCardPlace(link, href)
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-col gap-[3px] rounded-[10px] px-[13px] py-[11px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <span className="flex min-w-0 items-center gap-[5px] text-[12px] text-secondary-ink">
        <LinkIcon link={link} state={status?.state ?? null} className="size-3" />
        <span className="truncate">{linkCardState(link, status, href)}</span>
      </span>
      {title && <span className={link.kind === 'page' ? 'line-clamp-2 text-[13px] font-semibold text-ink [overflow-wrap:anywhere]' : 'truncate text-[13px] font-semibold text-ink'}>{title}</span>}
      {place && <span className="truncate text-[12px] text-secondary-ink">{place}</span>}
    </a>
  )
}
