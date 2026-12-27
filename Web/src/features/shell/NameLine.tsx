/**
 * Port of UsualUI/Thread/NameLine.swift's views (`StatusMark`, `StatusLine`, `WorkingNameLine`,
 * `ReplyNameLine`, `IdleNameLine`): the line under a chat's name. What it says is
 * `@/model/chat/nameLine`'s.
 */
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FirstThatFits } from '@/components/FirstThatFits'
import { type LinkNote, linkNoteText } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chooseNameLine, idleWords, markOf, type NameLine, nameLineOptions, replyWords, spokenNameLine, type StatusMark, untilNextMinute } from '@/model/chat/nameLine'
import type { Contact } from '@/model/contact'

/** The line for a chat or room now. `thread` is a Bot's; a room's line never says a Bot is replying. */
export function nameLineFor({ contact, members, thread, note, advanced, phone }: { contact: Contact; members: number; thread: ChatThread | null; note: LinkNote | null; advanced: boolean; phone: boolean }): NameLine | null {
  const processes = thread?.runningProcesses ?? []
  return chooseNameLine({
    link: note,
    reply: thread?.state.isRunning ? replyWords(thread.state) : null,
    workingSince: processes.length === 0 ? null : Math.min(...processes.map((process) => process.startedAt)),
    advanced,
    idle: idleWords(contact.kind, members, phone)
  })
}

export function NameLineView({ line, kind, phone = false }: { line: NameLine; kind: Contact['kind']; phone?: boolean }) {
  const since = line.kind === 'reply' || line.kind === 'background' ? line.since : null
  const seconds = useSecondsSince(since)
  const mark = markOf(line, kind)
  if (line.kind === 'link') {
    return (
      <span role="status" className={lineLook}>
        <Mark kind={mark} />
        <span className="truncate">{linkNoteText[line.note]}</span>
      </span>
    )
  }
  return (
    <span className={lineLook} aria-label={spokenNameLine(line, seconds)} role="img">
      <Mark kind={mark} />
      <FirstThatFits options={nameLineOptions(line, seconds, phone)} />
    </span>
  )
}

const lineLook = 'flex min-w-0 items-center gap-1 text-[12px] leading-4 text-secondary-ink tabular-nums'

/** One slot as wide as the link's spinner, so the words never move sideways from one state to the next. */
export function Mark({ kind }: { kind: StatusMark }) {
  return (
    <span aria-hidden="true" data-mark={kind} className="flex size-2.5 shrink-0 items-center justify-center">
      {kind === 'spinner' && <Loader2 className="size-2.5 motion-safe:animate-spin" />}
      {(kind === 'dot' || kind === 'pulse') && (
        <span className="relative inline-block size-1.5">
          {kind === 'pulse' && <span className="working-pulse bg-online" />}
          <span className="absolute inset-0 rounded-full bg-online" />
        </span>
      )}
    </span>
  )
}

/** Seconds since `since`, kept current on each whole minute; `null` when unknown. */
export function useSecondsSince(since: number | null): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    let timer: ReturnType<typeof setTimeout>
    const follow = () => {
      const time = Date.now()
      setNow(time)
      timer = setTimeout(follow, untilNextMinute(since, time))
    }
    follow()
    return () => clearTimeout(timer)
  }, [since])
  return since === null ? null : Math.max(0, now - since) / 1000
}
