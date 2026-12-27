/**
 * Port of UsualUI/QuickMessage/QuickMessageView.swift for Usual Bot Desktop's ⌥Space panel: pick a
 * Bot, write, add what you were looking at, and read the reply without leaving the app you're in.
 * The window is clear and as tall as the card (Desktop/src/mac/quickPanel.ts).
 */
import { ArrowUp, CircleAlert, ImagePlus, LoaderCircle, TextQuote, X } from 'lucide-react'
import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { type Clip, mostClips, mostClipText, withClips } from '@/features/trials/clips'
import type { PanelBot, PanelReply } from '@/features/trials/desk'
import { permissionWords } from '@/features/trials/permissionWords'
import { useDesk } from '@/features/trials/useDesk'
import { uuid } from '@/gateway/json'
import { local } from '@/lib/storage'
import type { DesktopPermission, DesktopTrials } from '@shared/desktopTrials'

const botKey = 'quickPanelBot'

type Note = { kind: 'needs'; what: 'text' | 'picture'; permission: DesktopPermission; asked: boolean } | { kind: 'problem'; words: string } | null

export function QuickPanel({ bridge }: { bridge: DesktopTrials }) {
  const { panel, reply, say } = useDesk()
  const { commandReturnToSend } = useChatPreferences()
  const [front, setFront] = useState<string | null>(null)
  const [chosen, setChosen] = useState(() => local.get(botKey))
  const [text, setText] = useState('')
  const [clips, setClips] = useState<Clip[]>([])
  const [note, setNote] = useState<Note>(null)
  const [grabbing, setGrabbing] = useState(false)
  /** The message under way or answered: its reply shows until the next one. */
  const [asked, setAsked] = useState<{ id: string; bot: string } | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLDivElement>(null)

  const bots = panel?.bots ?? []
  const bot = bots.find((candidate) => candidate.id === chosen) ?? bots.find((candidate) => candidate.isMain) ?? bots[0] ?? null
  const answer = asked && reply?.id === asked.id ? reply : null
  const answered = useRef(false)
  useEffect(() => {
    answered.current = answer?.reply.state === 'done' || answer?.reply.state === 'held'
  })

  useEffect(
    () =>
      bridge.onPanel((opened) => {
        setFront(opened.front)
        // The last question is over: a new one starts clean. A draft stays.
        if (answered.current) setAsked(null)
        box.current?.focus()
        requestAnimationFrame(() => requestAnimationFrame(() => bridge.panelDrawn()))
      }),
    [bridge]
  )

  // The window follows the card.
  useLayoutEffect(() => {
    const shown = card.current
    if (!shown) return
    const sizes = new ResizeObserver(() => bridge.sizePanel(Math.ceil(shown.getBoundingClientRect().height)))
    sizes.observe(shown)
    return () => sizes.disconnect()
  }, [bridge])

  useLayoutEffect(() => {
    const field = box.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(160, field.scrollHeight)}px`
  }, [text])

  const add = useCallback(
    async (what: 'text' | 'picture') => {
      if (grabbing) return
      if (clips.length >= mostClips) return setNote({ kind: 'problem', words: `Up to ${mostClips} per message. Remove one to add another.` })
      setGrabbing(true)
      setNote(null)
      const grab = await bridge.grab(what)
      setGrabbing(false)
      if (grab.kind === 'needs') return setNote({ kind: 'needs', what, permission: grab.permission, asked: grab.asked })
      if (grab.kind === 'failed') return setNote({ kind: 'problem', words: grabProblem(what, grab.why) })
      const clip: Clip =
        grab.kind === 'text'
          ? { id: uuid(), app: grab.app, kind: 'text', text: grab.text.slice(0, mostClipText) }
          : { id: uuid(), app: grab.app, kind: 'picture', data: new Blob([grab.png as BlobPart], { type: 'image/png' }) }
      setClips((before) => [...before, clip])
      announce(what === 'text' ? 'Added the selected text' : 'Added a picture of the window')
      if (grab.kind === 'text' && grab.text.length > mostClipText) setNote({ kind: 'problem', words: `Only the first ${mostClipText.toLocaleString()} characters were added.` })
      box.current?.focus()
    },
    [bridge, clips.length, grabbing]
  )

  const allow = async (need: Extract<Note, { kind: 'needs' }>) => {
    const allowed = await bridge.allow(need.permission)
    if (!allowed) return setNote({ ...need, asked: true })
    setNote(null)
    await add(need.what)
  }

  const canSend = bot !== null && (text.trim() !== '' || clips.length > 0)
  const send = () => {
    if (!bot || !canSend) return
    const message = withClips(text, clips)
    if (bot.isRoom && message.pictures.length > 0) return setNote({ kind: 'problem', words: 'Rooms take text only. Pick a Bot to send a picture.' })
    const id = uuid()
    say({ to: 'main', do: 'send', id, bot: bot.id, text: message.text, pictures: message.pictures })
    local.set(botKey, bot.id)
    setAsked({ id, bot: bot.name })
    setText('')
    setClips([])
    setNote(null)
  }

  const pressed = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      return bridge.closePanel()
    }
    if (event.altKey && event.metaKey && (event.code === 'Digit1' || event.code === 'Digit3')) {
      event.preventDefault()
      return void add(event.code === 'Digit1' ? 'picture' : 'text')
    }
    if (event.key !== 'Enter' || event.shiftKey || event.target !== box.current || event.metaKey !== commandReturnToSend) return
    event.preventDefault()
    send()
  }

  const rows = asked ? [] : [...(panel?.waiting ?? []).map((row) => ({ ...row, waits: true })), ...(panel?.working ?? []).map((row) => ({ ...row, waits: false }))].slice(0, 4)
  return (
    <div ref={card} className="p-5" onKeyDown={pressed}>
      <main aria-label="Quick message" className="flex flex-col gap-3 rounded-[18px] bg-floating p-3.5 shadow-float">
        {bots.length > 0 && <BotChoice bots={bots} chosen={bot?.id ?? ''} choose={setChosen} picked={() => setTimeout(() => box.current?.focus())} />}
        {clips.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Added from the screen">
            {clips.map((clip) => (
              <ClipChip key={clip.id} clip={clip} remove={() => (setClips((before) => before.filter((other) => other.id !== clip.id)), box.current?.focus())} />
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={box}
            value={text}
            rows={1}
            autoFocus
            onChange={(event) => setText(event.target.value)}
            placeholder={bot ? `Message ${bot.name}` : panel?.signedIn === false ? 'Sign in to a gateway in Usual Bot first' : 'Connecting…'}
            aria-label={bot ? `Message ${bot.name}` : 'Message'}
            className="thin-scroll message-text max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-ink outline-none placeholder:text-secondary-ink"
          />
          <Button size="icon-sm" className="rounded-full" disabled={!canSend} onClick={send} aria-label="Send">
            <ArrowUp />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="xs" disabled={grabbing} onClick={() => void add('text')} title="⌥⌘3">
            <TextQuote /> {front ? `Add what’s selected in ${front}` : 'Add the selected text'}
          </Button>
          <Button variant="ghost" size="xs" disabled={grabbing} onClick={() => void add('picture')} title="⌥⌘1">
            <ImagePlus /> Add a picture of its window
          </Button>
          {panel && panel.signedIn && !panel.online && <span className="ml-auto text-[12px] text-secondary-ink">Not connected</span>}
        </div>
        {note && <PanelNote note={note} allow={(need) => void allow(need)} dismiss={() => setNote(null)} />}
        {asked && <Reply bot={asked.bot} reply={answer?.reply ?? { state: 'opening' }} open={answer ? () => bridge.open(answer.path) : null} />}
        {rows.length > 0 && (
          <ul className="flex flex-col border-t border-border pt-2" aria-label="What your Bots are doing">
            {rows.map((row, index) => (
              <li key={index}>
                <button type="button" onClick={() => bridge.open(row.path)} className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 text-left text-[13px] outline-none hover:bg-selection focus-visible:bg-selection">
                  <span aria-hidden="true" className={row.waits ? 'size-2 shrink-0 rounded-full bg-needs-you-ink' : 'size-2 shrink-0 rounded-full bg-online'} />
                  <span className="shrink-0 font-medium text-ink">{row.name}</span>
                  <span className="truncate text-secondary-ink">{row.waits ? row.title : 'Working'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

/** `picked` is a click's: the arrow keys go on choosing. */
function BotChoice({ bots, chosen, choose, picked }: { bots: PanelBot[]; chosen: string; choose: (id: string) => void; picked: () => void }) {
  return (
    <fieldset className="thin-scroll flex gap-1 overflow-x-auto pb-0.5">
      <legend className="sr-only">Send to</legend>
      {bots.map((bot) => (
        <label
          key={bot.id}
          onPointerUp={picked}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-[13px] text-secondary-ink has-[:checked]:bg-selection has-[:checked]:text-ink has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
        >
          <input type="radio" name="bot" value={bot.id} checked={bot.id === chosen} onChange={() => choose(bot.id)} className="sr-only" />
          <AgentAvatar contact={{ id: bot.id, tint: bot.tint, activity: 'idle', kind: bot.isRoom ? 'room' : 'agent', details: bot.isMain ? { profile: 'default' } : {} } as never} size={24} showsStatus={false} picture={bot.picture} />
          {bot.name}
        </label>
      ))}
    </fieldset>
  )
}

function ClipChip({ clip, remove }: { clip: Clip; remove: () => void }) {
  const words = clip.kind === 'text' ? `${clip.text.trim().slice(0, 40)}${clip.text.trim().length > 40 ? '…' : ''}` : `${clip.app ?? 'Window'} window`
  const Icon = clip.kind === 'text' ? TextQuote : ImagePlus
  return (
    <li className="flex h-7 max-w-full items-center gap-1.5 rounded-full border border-border pr-1 pl-2.5 text-[12px] text-ink">
      <Icon aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink" />
      <span className="truncate">{words}</span>
      <Button variant="ghost" size="icon-xs" className="size-5 rounded-full" onClick={remove} aria-label={`Remove ${clip.kind === 'text' ? 'the selected text' : 'the picture'}`}>
        <X />
      </Button>
    </li>
  )
}

function PanelNote({ note, allow, dismiss }: { note: NonNullable<Note>; allow: (need: Extract<Note, { kind: 'needs' }>) => void; dismiss: () => void }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-xl bg-selection px-3 py-2 text-[13px] text-ink">
      <p className="min-w-0 flex-1">{note.kind === 'problem' ? note.words : permissionWords(note.permission, note.asked)}</p>
      {note.kind === 'needs' && (
        <Button size="sm" onClick={() => allow(note)}>
          {note.asked ? 'Open System Settings' : 'Continue'}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={dismiss}>
        {note.kind === 'needs' ? 'Not Now' : 'OK'}
      </Button>
    </div>
  )
}

function Reply({ bot, reply, open }: { bot: string; reply: PanelReply; open: (() => void) | null }) {
  const status = replyStatus(bot, reply)
  const text = reply.state === 'arriving' || reply.state === 'done' ? reply.text : ''
  useEffect(() => {
    if (reply.state === 'done' && text) announce(`${bot} replied: ${text}`)
    else if (reply.state !== 'arriving') announce(status)
    // Said once for each step, not for each word.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reply.state])
  const busy = reply.state === 'opening' || reply.state === 'waiting' || reply.state === 'behind' || reply.state === 'arriving'
  return (
    <section aria-label={`${bot}’s reply`} className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex items-center gap-2 text-[12px] text-secondary-ink">
        {busy && <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />}
        {reply.state === 'failed' && <CircleAlert aria-hidden="true" className="size-3.5 text-danger" />}
        <span className={reply.state === 'failed' ? 'min-w-0 flex-1 text-danger' : 'min-w-0 flex-1'}>{status}</span>
        {open && (
          <Button variant="outline" size="xs" onClick={open}>
            Open Chat
          </Button>
        )}
      </div>
      {text && <p className="thin-scroll message-text max-h-[320px] overflow-y-auto pr-2 break-words whitespace-pre-wrap text-ink select-text">{text}</p>}
    </section>
  )
}

export function replyStatus(bot: string, reply: PanelReply): string {
  switch (reply.state) {
    case 'opening':
      return `Opening ${bot}’s chat…`
    case 'waiting':
      return `Sent. ${bot} is working…`
    case 'behind':
      return `${bot} is busy with something else. This comes next.`
    case 'arriving':
      return `${bot} is writing…`
    case 'done':
      return reply.text ? bot : `Sent to ${bot}`
    case 'held':
      return 'You’re offline. It’s in the chat, and sends once Usual Bot reconnects.'
    case 'needsYou':
      return `${bot} needs an answer from you. Open the chat to give it.`
    case 'failed':
      return reply.words
  }
}

export function grabProblem(what: 'text' | 'picture', why: 'nothing' | 'gone' | 'noHelper' | 'failed'): string {
  if (why === 'noHelper') return 'Usual Bot’s helper isn’t running, so it can’t see other apps. Quit Usual Bot and open it again.'
  if (why === 'gone') return 'That window closed, so there’s no picture of it.'
  if (why === 'nothing') return what === 'text' ? 'Nothing is selected in the app you were in.' : 'No other app has a window open here.'
  return what === 'text' ? 'That app didn’t give its selected text. Copy it and paste it here.' : 'macOS didn’t give a picture of that window. Try again.'
}
