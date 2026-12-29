/**
 * Pick a Bot or room, send, and read the answer without leaving what you're doing. Below the message box,
 * anything waiting on your decision. The window is clear and as tall as the card
 * (Desktop/src/mac/quickPanel.ts); the main window sends, and says what comes back (quickChat.ts).
 */
import { ArrowUp, LoaderCircle } from 'lucide-react'
import { type KeyboardEvent, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { AgentAvatar, RoomAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { AttachmentChips } from '@/features/composer/AttachmentChips'
import { puttingBack, useLongPaste } from '@/features/composer/longPaste'
import { type Clip, grabKeys, withClips } from '@/features/desk/clips'
import type { PanelBot, PanelSending } from '@/features/desk/desk'
import { quickRecipient } from '@/features/desk/quickRecipient'
import { WaitingRows } from '@/features/desk/QuickPanelWaiting'
import { ScreenClips, ScreenMenu, ScreenNote, useScreenGrabs } from '@/features/desk/ScreenGrabs'
import { useDesk } from '@/features/desk/useDesk'
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'
import { pastedAttachment } from '@/model/chat/pastedText'
import type { Contact } from '@/model/contact'
import type { DesktopMac } from '@shared/desktopMac'

/** The conversation's pieces come with the first answer: the panel waits hidden, and light, until then. */
const loadAnswer = () => import('@/features/desk/QuickPanelAnswer')
const QuickPanelAnswer = lazy(loadAnswer)

/** What the panel handed over, until the main window says it went. */
interface Handed {
  id: string
  bot: PanelBot
  text: string
  clips: Clip[]
  pastes: Attachment[]
}

/** The next recipient for ⇥, or the previous for ⇧⇥, wrapping around. */
export function cycled(ids: readonly string[], from: string | undefined, by: 1 | -1): string | null {
  if (ids.length === 0) return null
  const index = Math.max(0, ids.indexOf(from ?? ''))
  return ids[(index + by + ids.length) % ids.length]
}

export function QuickPanel({ bridge }: { bridge: DesktopMac }) {
  const { panel, sending, answer, say } = useDesk()
  const [front, setFront] = useState<string | null>(null)
  const [chosen, setChosen] = useState<{ gateway: string | null; id: string } | null>(null)
  const [text, setText] = useState('')
  const [pastes, setPastes] = useState<Attachment[]>([])
  const [handed, setHanded] = useState<Handed | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Whose conversation the panel is in; `null` while writing a new message. */
  const [talking, setTalking] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const screen = useScreenGrabs(bridge, () => box.current?.focus())

  const bots = panel?.bots ?? []
  const gateway = panel?.gateway ?? null
  const last = chosen?.gateway === gateway ? chosen?.id : gateway ? quickRecipient.get(gateway) : null
  const picked = bots.find((bot) => bot.id === last) ?? bots[0] ?? null
  const partner = talking === null ? null : (bots.find((bot) => bot.id === talking) ?? null)
  const to = partner ?? picked
  const shown = partner && answer?.bot === partner.id ? answer : null
  const status = handed && sending?.id === handed.id ? sending.sending : null
  const isUploading = status?.state === 'uploading'

  const choose = (id: string) => {
    setChosen({ gateway, id })
    setProblem(null)
  }
  // Each time it opens: a new message, unless the last answer is still coming. A draft stays.
  const isAnswering = useRef(false)
  useEffect(() => {
    isAnswering.current = shown?.isAnswering === true || handed !== null
  })
  useEffect(
    () =>
      bridge.onPanel((opened) => {
        setFront(opened.front)
        if (!isAnswering.current) {
          setTalking(null)
          say({ to: 'main', do: 'newMessage' })
        }
        box.current?.focus()
        requestAnimationFrame(() => requestAnimationFrame(() => bridge.panelDrawn(window.innerHeight)))
      }),
    [bridge, say]
  )

  // What came of the message.
  const settled = useRef<string | null>(null)
  useEffect(() => {
    if (!handed || !status || settled.current === handed.id) return
    if (status.state === 'opening' || status.state === 'uploading') return
    settled.current = handed.id
    setHanded(null)
    const { clips, pastes: files } = handed
    if (status.state === 'stays') {
      // Back in the box, with why, unless you've written something else since.
      setText((now) => (now === '' ? handed.text : now))
      setProblem(status.words)
      return announce(status.words)
    }
    // What you typed while it went up stays.
    setText((now) => (now === handed.text ? '' : now))
    screen.remove(clips.map((clip) => clip.id))
    setPastes((now) => now.filter((paste) => !files.includes(paste)))
    if (gateway) quickRecipient.set(gateway, handed.bot.id)
    if (status.words) {
      setProblem(status.words)
      announce(status.words)
    } else setTalking(handed.bot.id)
  }, [handed, status, gateway, screen])

  // The window follows the card.
  useLayoutEffect(() => {
    const whole = card.current
    if (!whole) return
    const height = () => Math.ceil(whole.getBoundingClientRect().height)
    const sizes = new ResizeObserver(() => bridge.sizePanel(height()))
    sizes.observe(whole)
    // Left shorter than the card, it asks again: its end would be cut off, with no bar to say so.
    const resized = () => window.innerHeight < height() && bridge.sizePanel(height())
    window.addEventListener('resize', resized)
    return () => {
      sizes.disconnect()
      window.removeEventListener('resize', resized)
    }
  }, [bridge])

  useLayoutEffect(() => {
    const field = box.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(160, field.scrollHeight)}px`
  }, [text])

  const longPaste = useLongPaste({
    text,
    replaceText: setText,
    attachments: pastes,
    add: (files) => setPastes((now) => [...now, ...files]),
    remove: (paste) => setPastes((now) => now.filter((other) => other.id !== paste.id)),
    takesPastes: true,
    apple: true
  })

  // One message waits for its chat at a time. What you added from the screen can go alone.
  const canSend = to !== null && handed === null && (text.trim() !== '' || screen.clips.length > 0 || pastes.length > 0)
  const send = () => {
    if (!to || !canSend) return
    const message = withClips(text, screen.clips)
    const files = [...message.pictures, ...pastes.map(({ name, data }) => ({ name, data }))]
    const id = uuid()
    void loadAnswer()
    setProblem(null)
    setHanded({ id, bot: to, text, clips: screen.clips, pastes })
    say({ to: 'main', do: 'send', id, bot: to.id, text: message.text, files })
    // Files stay in the box until they're up, with the words that go with them.
    if (files.length === 0) setText('')
    longPaste.forgetUndo()
  }
  const takeBack = () => {
    if (!handed) return
    say({ to: 'main', do: 'takeBack', id: handed.id })
    settled.current = handed.id
    setText((now) => (now === '' ? handed.text : now))
    setHanded(null)
    box.current?.focus()
  }

  const nextBot = (by: 1 | -1) => {
    const next = cycled(bots.map((bot) => bot.id), to?.id, by)
    if (next) choose(next)
  }
  const pressed = (event: KeyboardEvent) => {
    // Return, ⌘Return and Esc first finish what an input method is composing.
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      return bridge.closePanel()
    }
    if (event.altKey && event.metaKey && grabKeys[event.code]) {
      event.preventDefault()
      return void screen.add(grabKeys[event.code])
    }
    if (event.target !== box.current) return
    if (longPaste.takeUndo(event.nativeEvent)) return event.preventDefault()
    if (event.key === 'Tab' && talking === null) {
      event.preventDefault()
      return nextBot(event.shiftKey ? -1 : 1)
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey) return
    event.preventDefault()
    if (!event.metaKey) send()
    else if (to) bridge.open(to.path)
  }

  // A click on something that takes no keys leaves them to the page itself: Esc still closes, and the rest is your message.
  useEffect(() => {
    const strayed = (event: globalThis.KeyboardEvent) => {
      if (event.target !== document.body || event.isComposing) return
      if (event.key === 'Escape') bridge.closePanel()
      else if (!event.metaKey && !event.ctrlKey) box.current?.focus()
    }
    document.addEventListener('keydown', strayed)
    return () => document.removeEventListener('keydown', strayed)
  }, [bridge])

  const waitsForCard = (shown?.approvals.length ?? 0) > 0
  const placeholder = !to ? (panel?.signedIn === false ? 'Sign in to a gateway in Usual Bot first' : 'Connecting…') : partner ? (waitsForCard ? 'Answer the card above' : `Reply to ${to.name}`) : `Message ${to.name}`
  return (
    // A click beside the card closes the panel, as clicking away does.
    <div ref={card} className="px-10 pt-5 pb-10" onKeyDown={pressed} onPointerDown={(event) => event.target === event.currentTarget && bridge.closePanel()}>
      <main aria-label="Quick message" className="flex flex-col rounded-[24px] bg-floating shadow-float select-none">
        {partner ? (
          <>
            <AnswerHeader bots={bots} bot={partner} open={() => bridge.open(partner.path)} />
            {shown && gateway && (
              <Suspense>
                <QuickPanelAnswer answer={shown} bot={partner} gateway={gateway} isDemo={panel?.isDemo ?? false} isOnline={panel?.online ?? false} open={() => bridge.open(shown.path)} say={say} />
              </Suspense>
            )}
          </>
        ) : (
          bots.length > 0 && <Recipients bots={bots} chosen={to?.id ?? ''} choose={choose} picked={() => setTimeout(() => box.current?.focus())} />
        )}
        <ScreenClips screen={screen} />
        {pastes.length > 0 && (
          <div className="px-3 pt-1.5">
            <AttachmentChips
              attachments={pastes}
              onRemove={(paste) => setPastes((now) => now.filter((other) => other.id !== paste.id))}
              pastes={{
                save: (paste, words) => setPastes((now) => (words === '' ? now.filter((other) => other.id !== paste.id) : now.map((other) => (other.id === paste.id ? { ...pastedAttachment(words), id: paste.id, name: paste.name } : other)))),
                putBack: (paste, words) => {
                  setPastes((now) => now.filter((other) => other.id !== paste.id))
                  setText((now) => puttingBack(now, words))
                  box.current?.focus()
                }
              }}
            />
          </div>
        )}
        <div className="mx-4 mt-2.5 mb-3.5 flex items-end gap-1 rounded-[24px] bg-selection py-1.5 pr-1.5 pl-2.5">
          <ScreenMenu screen={screen} front={front} />
          <textarea
            ref={box}
            value={text}
            rows={1}
            autoFocus
            onPaste={longPaste.onPaste}
            onChange={(event) => {
              longPaste.forgetUndo()
              setText(event.target.value)
            }}
            placeholder={placeholder}
            aria-label={to ? `Message ${to.name}` : 'Message'}
            className="thin-scroll max-h-40 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[17px] leading-6 text-ink outline-none placeholder:text-secondary-ink"
          />
          <Button size="icon" className="rounded-full" disabled={!canSend} onClick={send} aria-label={isUploading ? 'Sending' : 'Send'}>
            {isUploading ? <LoaderCircle className="animate-spin" /> : <ArrowUp strokeWidth={2.5} />}
          </Button>
        </div>
        <ScreenNote screen={screen} />
        <SendStatus name={handed?.bot.name ?? ''} status={status} problem={problem} takeBack={takeBack} />
        {!partner && (
          <>
            {panel && panel.waiting.length > 0 && <WaitingRows rows={panel.waiting} isOnline={panel.online} open={(path) => bridge.open(path)} answer={(given) => say({ to: 'main', do: 'answerRow', answer: given })} />}
            <KeyHints next={() => nextBot(1)} send={send} open={() => to && bridge.open(to.path)} close={() => bridge.closePanel()} />
          </>
        )}
      </main>
    </div>
  )
}

const faceOf = (bot: PanelBot) => ({ id: bot.id, name: bot.name, tint: bot.tint, activity: 'idle', kind: bot.isRoom ? 'room' : 'agent', memberIds: [], details: bot.isMain ? { profile: 'default' } : {} }) as unknown as Contact

/** The main window sends each Bot's picture: a room's Bots are among `bots` too. */
function Face({ bot, bots, size }: { bot: PanelBot; bots: PanelBot[]; size: number }) {
  if (!bot.isRoom) return <AgentAvatar contact={faceOf(bot)} size={size} showsStatus={false} picture={bot.picture} />
  const members = (bot.members ?? []).flatMap((id) => bots.find((other) => other.id === id) ?? [])
  return (
    // The rim between the two is what's behind them, and that's the panel here.
    <span className="contents [--window:var(--floating)]">
      <RoomAvatar members={members.map(faceOf)} size={size} pictureOf={(id) => members.find((member) => member.id === id)?.picture ?? null} />
    </span>
  )
}

/** Agents and rooms, in the sidebar's order. `picked` is a click's: the arrow keys go on choosing. */
function Recipients({ bots, chosen, choose, picked }: { bots: PanelBot[]; chosen: string; choose: (id: string) => void; picked: () => void }) {
  const row = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    row.current?.querySelector('input:checked')?.closest('label')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [chosen])
  return (
    // A fieldset is as wide as all it holds unless told otherwise, and then the window scrolls, not the row.
    <fieldset ref={row} className="flex min-w-0 gap-3.5 overflow-x-auto px-[22px] pt-5 pb-1.5 [scrollbar-width:none]">
      <legend className="sr-only">Send to</legend>
      {bots.map((bot) => (
        <label
          key={bot.id}
          onPointerUp={picked}
          title={bot.name.length > 9 ? bot.name : undefined}
          className="group flex w-16 shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-lg text-[12px] text-secondary-ink has-[:checked]:text-ink has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
        >
          <input type="radio" name="bot" value={bot.id} checked={bot.id === chosen} onChange={() => choose(bot.id)} className="sr-only" />
          <span className="rounded-full border-2 border-transparent p-0.5 group-has-[:checked]:border-ink">
            <Face bot={bot} bots={bots} size={40} />
          </span>
          <span className="w-full truncate text-center">{bot.name}</span>
        </label>
      ))}
    </fieldset>
  )
}

function AnswerHeader({ bot, bots, open }: { bot: PanelBot; bots: PanelBot[]; open: () => void }) {
  return (
    <header className="flex items-center gap-3 border-b border-border py-3.5 pr-3.5 pl-5">
      <Face bot={bot} bots={bots} size={32} />
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="truncate text-[15px] font-semibold text-ink">{bot.name}</h1>
        {bot.about && <p className="truncate text-[12.5px] text-secondary-ink">{bot.about}</p>}
      </div>
      <Button variant="outline" size="sm" className="rounded-full" onClick={open}>
        Open Chat <Kbd aria-hidden="true">⌘↵</Kbd>
      </Button>
    </header>
  )
}

/** Under the box: a message waiting for its chat to open, or why the last one didn't go. */
function SendStatus({ name, status, problem, takeBack }: { name: string; status: PanelSending | null; problem: string | null; takeBack: () => void }) {
  if (status?.state === 'opening') {
    return (
      <div role="status" className="flex items-center gap-2 px-[26px] pb-3 text-[12.5px] text-secondary-ink">
        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
        <span className="min-w-0 flex-1">Opening {name}’s chat. Sends when it’s ready.</span>
        <Button variant="ghost" size="xs" onClick={takeBack}>
          Cancel
        </Button>
      </div>
    )
  }
  return problem ? <p className="px-[26px] pb-3 text-[12.5px] text-secondary-ink">{problem}</p> : null
}

/** What the keys do, and a click on one does the same. The keyboard stays in the message box. */
function KeyHints({ next, send, open, close }: { next: () => void; send: () => void; open: () => void; close: () => void }) {
  const hint = (key: string, label: string, act: () => void) => (
    <button type="button" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={act} className="flex cursor-pointer items-center gap-1.5 hover:text-ink">
      <Kbd>{key}</Kbd>
      {label}
    </button>
  )
  return (
    <div aria-hidden="true" className="flex items-center gap-[18px] border-t border-border px-[22px] py-2.5 text-[12px] text-secondary-ink">
      {hint('⇥', 'Next chat', next)}
      {hint('↵', 'Send', send)}
      {hint('⌘↵', 'Open chat', open)}
      <span className="flex-1" />
      {hint('esc', 'Close', close)}
    </div>
  )
}
