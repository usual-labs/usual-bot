/**
 * Port of UsualUI/Thread/TranscriptView.swift's `ItemView`, `UserBubbleContent` and
 * Bubbles.swift's `AgentBubble`, RoutineLine.swift and BotTalkLines.swift's `BotExchangeLine`: a
 * transcript item as a conversation shows it.
 */
import { ChevronRight, Clock, GitBranch, MessageSquare, MessagesSquare, Phone } from 'lucide-react'
import { memo, type ReactNode, useContext, useMemo, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { messageParts } from '@/features/composer/quotes'
import { memberColorClass, memberColorStyle, type MemberColor } from '@/features/rooms/memberColor'
import { fileKind } from '@/features/files/fileKind'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { refName, splitAttachments, type AttachmentRef } from '@/model/chat/attachment'
import { callClock, spokenClock } from '@/model/voice/callClock'
import { type BotExchange, exchangeSteps, exchangeSummary } from '@/model/chat/botTalk'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import { shownFileName } from '@/model/chat/pastedText'
import { isVoiceNote, splitVoiceNote } from '@/model/chat/voiceNote'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import { detected } from '@/model/chat/detectedText'
import { cn } from '@/lib/utils'
import { AnsweredApprovalsLine, PluginCardLine } from '@/features/thread/ChatCardLines'
import { useShell } from '@/features/shell/ShellContext'
import { ActivityLine, Caption, CommandOutput, FoldedRow, NoticeLine, ProgressLines, ReportPeek, WorkingRow } from '@/features/thread/FoldedLines'
import { MediaView } from '@/features/thread/Media'
import { useChatPicture } from '@/features/thread/chatPicture'
import { fileName, MediaContext, openMedia, useMediaSource } from '@/features/thread/mediaSource'
import { useChatFinder } from '@/features/thread/chatFinder'
import { isOnlyPictures, MessageBody, PlainText } from '@/features/thread/MessageText'
import { MessageRow } from '@/features/thread/MessageRow'
import { BotAnswerLine, BotAskLine, BotMessageLine, ResultLine } from '@/features/thread/ReportLines'
import { XPostCards } from '@/features/thread/XPostCard'
import { isToolActivity, type WorkingWords } from '@/features/thread/transcriptRows'
import { WaitingAsksContext } from '@/features/thread/transcriptContext'

/** Rooms only: who wrote a member's reply. */
export interface MemberAuthor {
  name: string
  contact: Contact | null
  /** The member's handle: a quote of its words mentions it, so the reply goes to that member. */
  handle?: string | null
  /** Its avatar's colour, which its name shows in. */
  color?: MemberColor | null
}

export interface ItemViewProps {
  item: TranscriptItem
  /** The chat or room, for which message Read Aloud reads. */
  scope: string
  agentName: string
  joinsAbove?: boolean
  joinsBelow?: boolean
  /** Transcripts for a reply's voice memos, by path. */
  spokenTexts?: Record<string, string>
  /** The message still being written: its dates, addresses and the like aren't looked for until it's done. */
  writing?: boolean
  /** What the Bot is doing now, for the newest tool line to say. */
  working?: WorkingWords | null
  author?: MemberAuthor | null
}

/** A Bot's message. On a wide page its words sit on the pane, the column's width; on a phone it's a bubble as wide as its text, and messages in a row share a corner where they meet. `bare`: only pictures that came together, which need none. */
export function AgentBubble({ joinsAbove = false, joinsBelow = false, found = false, bare = false, children }: { joinsAbove?: boolean; joinsBelow?: boolean; found?: boolean; bare?: boolean; children: ReactNode }) {
  const { isPhone } = useShell()
  if (!isPhone || bare) {
    return (
      <div data-found-bubble={found || undefined} className="w-full min-w-0 rounded-lg text-ink">
        {children}
      </div>
    )
  }
  return (
    <div
      // What a jump to this message outlines (`.found-row` in thread.css).
      data-found-bubble={found || undefined}
      className="bot-side max-w-[min(var(--bubble-max),100%)] min-w-0 bg-bubble px-3.5 py-[9px] text-ink"
      style={{ borderRadius: `${joinsAbove ? 6 : 18}px 18px 18px ${joinsBelow ? 6 : 18}px` }}
    >
      {children}
    </div>
  )
}

/** An item of the conversation. On a wide page a turn starts further down: the rows' own spacing, and as much again unless it joins the reply above. */
export const ItemView = memo(function ItemView(props: ItemViewProps) {
  const { isPhone } = useShell()
  return (
    <div className={cn('flex w-full min-w-0 flex-col', !isPhone && !props.joinsAbove && 'pt-3')}>
      <ItemContent {...props} />
    </div>
  )
})

function ItemContent({ item, scope, agentName, joinsAbove = false, joinsBelow = false, spokenTexts, writing = false, working = null, author = null }: ItemViewProps) {
  const content = item.content
  const readingKey = `${scope}:${item.id}`
  switch (content.kind) {
    case 'user':
      return (
        <MessageRow item={item} text={messageParts(splitAttachments(content.text).text).flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n')} author="You" isMine readingKey={readingKey}>
          <UserBubbleContent text={content.text} itemId={item.id} detects={!writing} said={item.date} />
        </MessageRow>
      )
    case 'assistant':
      return (
        <div className={cn('w-full', joinsAbove && 'phone:-mt-2')}>
          <MessageRow item={item} text={content.text} author={agentName} isMine={false} readsAloud readingKey={readingKey}>
            {/* Each at its own width, as the Mac's leading VStack, and never wider than the row. */}
            <div className="flex w-full min-w-0 flex-col items-start gap-2">
              <AgentBubble joinsAbove={joinsAbove} joinsBelow={joinsBelow} bare={isOnlyPictures(content.text)} found>
                <MessageBody text={content.text} place={{ item: item.id, author: null }} spokenTexts={spokenTexts} detects={!writing} said={item.date} />
              </AgentBubble>
              <XPostCards text={content.text} />
            </div>
          </MessageRow>
        </div>
      )
    case 'member': {
      const name = author?.name ?? content.id
      return (
        <MessageRow item={item} text={content.text} author={name} mention={author?.handle ?? null} isMine={false} readsAloud readingKey={readingKey} bubbleInset={author?.contact ? 38 : 0}>
          <div className="flex w-full min-w-0 items-start gap-2.5">
            {author?.contact && <AgentAvatar contact={author.contact} size={28} showsStatus={false} />}
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <span className={cn('text-[12.5px] font-semibold', author?.color ? memberColorClass : 'text-secondary-ink')} style={author?.color ? memberColorStyle(author.color) : undefined}>
                {name}
              </span>
              <MemberMedia profile={author?.contact ? profileOf(author.contact) : null}>
                <AgentBubble bare={isOnlyPictures(content.text)} found>
                  <MessageBody text={content.text} place={{ item: item.id, author: content.id }} detects={!writing} said={item.date} />
                </AgentBubble>
                <XPostCards text={content.text} />
              </MemberMedia>
            </div>
          </div>
        </MessageRow>
      )
    }
    case 'activity':
      return <ActivityLine steps={content.steps} agentName={agentName} working={working} />
    case 'progress':
      return <ProgressLines todos={content.todos} helpers={content.helpers} />
    case 'notice':
      return <NoticeLine text={content.text} />
    case 'viewNotice':
      return <ViewNoticeLine simple={content.simple} advanced={content.advanced} />
    case 'voiceCall':
      return <VoiceCallLine seconds={content.seconds} />
    case 'result':
      return <ResultLine title={content.title} detail={content.detail} />
    case 'routine':
      return <RoutineLine item={item} name={content.name} output={content.output} readingKey={readingKey} />
    case 'botMessage':
      return <BotMessageLine from={content.from} text={content.text} />
    case 'botAsk':
      return <BotAskRow item={item} />
    case 'botAnswer':
      return <BotAnswerLine answers={content.answers} />
    case 'approvals':
      return <AnsweredApprovalsLine answers={content.answers} />
    case 'pluginCard':
      return <PluginCardLine plugin={content.plugin} text={content.text} />
    case 'output':
      return (
        <MessageRow item={item} text={content.text} author={agentName} isMine={false} readingKey={readingKey}>
          <CommandOutput text={content.text} />
        </MessageRow>
      )
    case 'background':
      return (
        <MessageRow item={item} text={content.result} author={agentName} isMine={false} readsAloud readingKey={readingKey}>
          <div className="flex w-full min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-secondary-ink">
              <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="line-clamp-2">Background task: {content.task}</span>
            </span>
            <AgentBubble>
              <MessageBody text={content.result} place={{ item: item.id, author: null }} />
            </AgentBubble>
          </div>
        </MessageRow>
      )
  }
}

/** A notice with a plain form for the Simple view: switching views redraws it in the other. */
function ViewNoticeLine({ simple, advanced }: { simple: string; advanced: string }) {
  const { advancedView } = useChatPreferences()
  return <NoticeLine text={advancedView ? advanced : simple} />
}

/** A call that came up in this chat, and how long it was, as a date between messages is shown. Only this app keeps it. */
function VoiceCallLine({ seconds }: { seconds: number }) {
  return (
    <p role="note" aria-label={`Voice call, ${spokenClock(seconds)}`} className="flex w-full items-center justify-center gap-1.5 pt-3 text-[12px] text-secondary-ink">
      <Phone className="size-3 fill-current" aria-hidden="true" />
      <span aria-hidden="true">Voice call · {callClock(seconds)}</span>
    </p>
  )
}

function BotAskRow({ item }: { item: TranscriptItem }) {
  const waiting = useContext(WaitingAsksContext)
  if (item.content.kind !== 'botAsk') return null
  return <BotAskLine ask={item.content.ask} waiting={waiting.has(item.content.ask.id)} />
}

/** Your message as wide as its text: attachments above the bubble, and inside it what it quotes, each quote with what you said to it. */
/** Your message as wide as its text: attachments above the bubble, and inside it what it quotes. `itemId`: the message it is, for a quote in it to come back to; absent while it's being sent. */
export function UserBubbleContent({ text, itemId = null, detects = false, said = null }: { text: string; itemId?: number | null; detects?: boolean; said?: number | null }) {
  const finder = useChatFinder()
  const { text: withQuote, attachments } = splitAttachments(text)
  // A voice note's transcript rides at the end of the text; it shows under the note instead.
  const spoken = attachments.some((ref) => isVoiceNote(ref.path)) ? splitVoiceNote(withQuote) : { text: withQuote, transcript: null }
  const parts = messageParts(spoken.text)
  // Audio and video you sent get a player; the rest show as tiles.
  const isPlayable = (ref: AttachmentRef) => ref.kind === 'file' && ['audio', 'video'].includes(fileKind(ref.path))
  const playable = attachments.filter(isPlayable)
  const tiles = attachments.filter((ref) => !isPlayable(ref))
  return (
    <div data-found-bubble={itemId !== null || undefined} className="flex max-w-(--bubble-max) min-w-0 flex-col items-end gap-1.5 rounded-[18px]">
      {playable.map((ref) => (
        <div key={ref.path} className="w-full max-w-[440px] rounded-[18px] bg-selection p-2.5">
          <MediaView path={ref.path} transcript={isVoiceNote(ref.path) ? (spoken.transcript ?? undefined) : undefined} voice={isVoiceNote(ref.path)} />
        </div>
      ))}
      {tiles.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {tiles.map((ref) => (
            <AttachmentTile key={ref.path} attachment={ref} />
          ))}
        </div>
      )}
      {parts.length > 0 && (
        <div className="message-text flex min-w-0 flex-col gap-1.5 rounded-[18px] bg-user-bubble px-3 py-[9px] text-user-bubble-ink select-text phone:px-3.5" style={{ overflowWrap: 'anywhere' }}>
          {parts.map((part, index) =>
            part.kind === 'quote' ? (
              // In a chat or room it shows the message it came from, with a way back.
              finder && itemId !== null ? (
                <button
                  key={index}
                  type="button"
                  title="Show the quoted message"
                  onClick={() => finder.followQuote(part.text, itemId)}
                  className={cn(
                    'line-clamp-2 cursor-pointer border-l-2 border-user-bubble-ink/35 pl-2 text-left text-[13px] text-user-bubble-ink/70 outline-none hover:text-user-bubble-ink focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    index > 0 && parts[index - 1].kind !== 'quote' && 'mt-1'
                  )}
                >
                  {part.text}
                </button>
              ) : (
                // A little more room above a quote that follows your words.
                <p key={index} className={cn('line-clamp-2 border-l-2 border-user-bubble-ink/35 pl-2 text-[13px] text-user-bubble-ink/70', index > 0 && parts[index - 1].kind !== 'quote' && 'mt-1')}>
                  {part.text}
                </p>
              )
            ) : (
              <PlainText key={index} text={part.text} items={detects ? detected(part.text, said) : undefined} />
            )
          )}
        </div>
      )}
    </div>
  )
}

/** A file you sent: an image as a thumbnail from this browser's copy or the gateway's, anything else as its name. Either opens in the viewer. */
function AttachmentTile({ attachment }: { attachment: AttachmentRef }) {
  const source = useMediaSource()
  const isImage = attachment.kind === 'image' || fileKind(attachment.path) === 'image'
  const { phase } = useChatPicture(isImage ? attachment.path : null)
  const name = refName(attachment) || fileName(attachment.path)
  // A long paste (`pastedText.ts`) by what it is rather than its generated name.
  const shown = shownFileName(name)
  return (
    <button
      type="button"
      title={`Open ${shown}`}
      onClick={() => openMedia(source, { name, path: attachment.path })}
      className="flex cursor-pointer items-center gap-2 overflow-hidden rounded-[14px] border border-border bg-pane text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {isImage && phase.kind === 'ready' ? (
        <img src={phase.url} alt={name} className="block max-h-40 max-w-[220px] object-cover" />
      ) : (
        <span className="flex max-w-[220px] flex-col px-3 py-2">
          <span className="truncate text-[13px] font-medium text-ink">{shown}</span>
          <span className="text-[12px] text-secondary-ink">{isImage ? (phase.kind === 'failed' ? 'Image' : 'Getting the image…') : shown === name ? 'File' : 'Text'}</span>
        </span>
      )}
    </button>
  )
}

/**
 * A routine's output, posted in its Bot's chat: a message from the Bot with the routine's name over
 * it. A long one shows its start with Show All; one with nothing in it is only its line. Settings ›
 * General can fold them back for a Bot whose routines are noise.
 */
function RoutineLine({ item, name, output, readingKey }: { item: TranscriptItem; name: string; output: string; readingKey: string }) {
  const preferences = useChatPreferences()
  const label = fromRoutine(name)
  if (!preferences.showsRoutineResults || output === '')
    return (
      <FoldedRow icon={Clock} opens={output !== ''} label={label}>
        <ReportPeek text={output} style="markdown" />
      </FoldedRow>
    )
  return (
    <MessageRow item={item} text={output} author={label} isMine={false} readsAloud readingKey={readingKey}>
      <div className="flex w-full min-w-0 flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-secondary-ink">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="line-clamp-2">{label}</span>
        </span>
        <AgentBubble>
          <ReportPeek text={output} style="markdown" />
        </AgentBubble>
      </div>
    </MessageRow>
  )
}

/**
 * Another Bot's message and everything this Bot did for it, as one folded line. The reply went back
 * to that Bot, so none of it is a message to you: it stays folded until you open it.
 */
export function BotExchangeLine({ exchange, items, agentName, scope, running, reveals }: { exchange: BotExchange; items: readonly TranscriptItem[]; agentName: string; scope: string; running: boolean; reveals: boolean }) {
  const preferences = useChatPreferences()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? reveals
  const first = items[exchange.start]
  const rest = items.slice(exchange.start + 1, exchange.end).filter((item) => preferences.advancedView || !isToolActivity(item))
  const steps = exchangeSteps(exchange, items)
  let title = exchangeSummary(exchange, false)
  if (steps > 0 && preferences.advancedView) title += ` · ${steps === 1 ? '1 step' : `${steps} steps`}`
  const Icon = exchange.isNote ? MessageSquare : MessagesSquare
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 text-left text-[13px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {running ? (
          <WorkingRow words={{ text: exchangeSummary(exchange, true) }} />
        ) : (
          <>
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">{title}</span>
          </>
        )}
        <ChevronRight aria-hidden="true" className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="ml-[7px] flex min-w-0 flex-col gap-2 border-l-[1.5px] border-secondary-ink/35 pl-3.5">
          {first?.content.kind === 'botMessage' && first.content.text !== '' && (
            <>
              <Caption text={`${exchange.from} wrote`} />
              <ReportPeek text={first.content.text} style="markdown" />
            </>
          )}
          {rest.map((item, index) => (
            <ItemView key={item.id} item={item} scope={scope} agentName={agentName} writing={running && index === rest.length - 1} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Files a room member names live in its own profile, as on the Mac (`mediaProfile`). */
function MemberMedia({ profile, children }: { profile: string | null; children: ReactNode }) {
  const source = useMediaSource()
  const value = useMemo(() => (source && profile ? { ...source, profile } : source), [source, profile])
  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
}
