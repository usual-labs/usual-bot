/**
 * Port of UsualUI/QuickMessage/QuickMessageView.swift's `QuickAnswer`: what came back since you sent
 * from the ⌥Space panel, drawn with the chat's own pieces, and its requests answered there. What
 * takes more room than the panel has (secrets, sign-ins, widgets) opens the chat.
 */
import '@/features/thread/thread.css'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { announce } from '@/components/announce'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { ActivityLine, CommandOutput, NoticeLine } from '@/features/thread/FoldedLines'
import { UserBubbleContent } from '@/features/thread/ItemView'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { MessageBody } from '@/features/thread/MessageText'
import { ApprovalCard } from '@/features/thread/cards/ApprovalCard'
import { CardActions, CardButton, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'
import { QuestionCard } from '@/features/thread/cards/QuestionCard'
import type { PanelAnswer, PanelBot, ToMain } from '@/features/trials/desk'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

const nothing = () => undefined
/** The chat's pieces ask the shell only whether this is a phone. */
const shell: ShellUI = {
  isPhone: false,
  isRail: false,
  toggleSidebar: nothing,
  palette: false,
  setPalette: nothing,
  shortcutsSheet: false,
  setShortcutsSheet: nothing,
  newBot: nothing,
  newRoom: nothing,
  terminalShown: false,
  setTerminalShown: nothing,
  calling: null,
  startCall: nothing,
  endCall: nothing,
  showDialog: nothing
}

export default function QuickPanelAnswer({ answer, bot, gateway, isDemo, isOnline, open, say }: { answer: PanelAnswer; bot: PanelBot; gateway: string; isDemo: boolean; isOnline: boolean; open: () => void; say: (message: ToMain) => void }) {
  const scroll = useRef<HTMLDivElement>(null)
  // Its newest words stay in sight as they come.
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  })
  const opened = useRef(open)
  useEffect(() => {
    opened.current = open
  })
  const media = useMemo<MediaSource>(
    // Too small for a file: it opens beside the chat, in the main window.
    () => ({ gatewayId: gateway, profile: answer.profile, sessionId: null, isDemo, openFile: () => opened.current(), isOnline }),
    [gateway, answer.profile, isDemo, isOnline]
  )
  const wasAnswering = useRef(answer.isAnswering)
  useEffect(() => {
    if (wasAnswering.current && !answer.isAnswering) announce(`${bot.name} replied`)
    wasAnswering.current = answer.isAnswering
  }, [answer.isAnswering, bot.name])
  return (
    <ShellProvider value={shell}>
      <MediaContext.Provider value={media}>
        <section ref={scroll} aria-label={`${bot.name}’s reply`} className="thin-scroll flex max-h-[380px] flex-col gap-3 overflow-y-auto px-5 py-4 select-text">
          {answer.items.map((item) => (
            <Item key={item.id} item={item} bot={bot.name} authors={answer.authors} />
          ))}
          {answer.draft !== '' && <MessageBody text={answer.draft} place={null} />}
          {answer.working !== null && <p className="text-[13px] text-secondary-ink">{answer.working}</p>}
          {answer.failure && (
            <CardSurface label={answer.failure.title}>
              <CardTitle icon={TriangleAlert}>{answer.failure.title}</CardTitle>
              {answer.failure.detail && answer.failure.detail !== answer.failure.title && <CardNote>{answer.failure.detail}</CardNote>}
              <OpenChat open={open} />
            </CardSurface>
          )}
          {answer.approvals.map(({ prompt, asker }) => (
            <ApprovalCard key={prompt.id} approval={prompt} agentName={asker} disabled={!isOnline} onAnswer={(choice) => say({ to: 'main', do: 'answerApproval', id: prompt.id, choice })} />
          ))}
          {answer.questions.map((prompt) => (
            <QuestionCard
              key={prompt.id}
              prompt={prompt}
              agentName={bot.name}
              answersFromBox={prompt.questions.length === 1 && !prompt.questions[0]?.allowsMultiple}
              onAnswer={(answers) => say({ to: 'main', do: 'answerQuestion', id: prompt.id, answers })}
              onSkip={() => say({ to: 'main', do: 'answerQuestion', id: prompt.id, answers: null })}
            />
          ))}
          {answer.others.map((title) => (
            <CardSurface key={title} label={title}>
              <CardTitle icon={TriangleAlert}>{title}</CardTitle>
              <OpenChat open={open} />
            </CardSurface>
          ))}
        </section>
      </MediaContext.Provider>
    </ShellProvider>
  )
}

function OpenChat({ open }: { open: () => void }) {
  return (
    <CardActions>
      <CardButton prominent onClick={open}>
        Open Chat
      </CardButton>
    </CardActions>
  )
}

function Item({ item, bot, authors }: { item: TranscriptItem; bot: string; authors: Record<string, string> }) {
  const { content } = item
  switch (content.kind) {
    case 'user':
      return (
        <div className="flex flex-col items-end">
          <UserBubbleContent text={content.text} />
        </div>
      )
    case 'assistant':
      return <MessageBody text={content.text} place={null} />
    case 'member':
      return (
        <div className="flex flex-col gap-1">
          <span className="text-[12.5px] font-semibold text-secondary-ink">{authors[content.id] ?? content.id}</span>
          <MessageBody text={content.text} place={null} />
        </div>
      )
    case 'background':
      return <MessageBody text={content.result} place={null} />
    case 'activity':
      return <ActivityLine steps={content.steps} agentName={bot} working={null} />
    case 'notice':
      return <NoticeLine text={content.text} />
    case 'viewNotice':
      return <NoticeLine text={content.simple} />
    case 'output':
      return <CommandOutput text={content.text} />
    default:
      // Lines about other Bots, routines and calls are the chat's.
      return null
  }
}
