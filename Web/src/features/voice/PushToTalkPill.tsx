/**
 * Port of UsualUI/QuickMessage/PushToTalkPill.swift and App/macOS/PushToTalkKey.swift's watching:
 * the key Settings › General chose, heard while the page has the keyboard, and the pill at the
 * top of the page while it listens: who it's for, the words so far over the waveform, and how
 * to send or cancel; then a moment of "Sent" or why it didn't go. The red dot says the microphone
 * is on, beside the browser's own sign.
 *
 * The Mac's pill floats over every app, at the bottom of the screen; a page's floats over the page,
 * at the top, as the message box is at the bottom.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, LoaderCircle, Mic } from 'lucide-react'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { barHeight, pillBars } from '@/features/voice/waveform'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { PushToTalk } from '@/model/voice/pushToTalk'
import { HoldKey, holdKeyChoices, pushToTalkChoices } from '@/model/voice/pushToTalkKey'
import { readAloudModel } from '@/model/voice/readAloud'

/** Watches the chosen key and shows the pill. Mounted once, in the shell. */
export function PushToTalkHost() {
  const app = useApp()
  const choices = useModel(pushToTalkChoices)
  const choice = holdKeyChoices(isAppleKeyboard()).find((candidate) => candidate.code === choices.key) ?? null
  const [talk] = useState(
    () =>
      new PushToTalk(
        () => app.active,
        () => readAloudModel.inCall,
        pushToTalkChoices
      )
  )
  useModel(talk)
  const code = choice?.code ?? null

  useEffect(() => {
    if (!code) return
    const hold = new HoldKey(code, talk, () => !typingPassword())
    const down = (event: KeyboardEvent) => {
      if (event.isComposing || !hold.down(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const up = (event: KeyboardEvent) => {
      if (hold.up(event)) event.preventDefault()
    }
    const click = () => hold.interrupt()
    const lost = () => hold.lost()
    const hidden = () => {
      if (document.hidden) hold.lost()
    }
    // Before the page's own keys, so a dialog that keeps Esc to itself can't hide it.
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('pointerdown', click, true)
    window.addEventListener('blur', lost)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('pointerdown', click, true)
      window.removeEventListener('blur', lost)
      document.removeEventListener('visibilitychange', hidden)
      hold.stop()
      talk.cancel()
    }
  }, [code, talk])

  if (talk.phase.kind === 'idle') return null
  return <PushToTalkPill talk={talk} keyName={choice?.shortLabel ?? ''} />
}

function typingPassword(): boolean {
  const focused = document.activeElement
  return focused instanceof HTMLInputElement && focused.type === 'password'
}

/** `atBottom` in Usual Bot Desktop's own window: it grows up, so the newest words stay where they are. */
export function PushToTalkPill({ talk, keyName, atBottom = false }: { talk: PushToTalk; keyName: string; atBottom?: boolean }) {
  const phase = talk.phase
  const listening = phase.kind === 'idle' || phase.kind === 'listening'
  const title = listening ? `Listening for ${talk.recipientName}` : phase.kind === 'sending' ? `Sending to ${talk.recipientName}` : phase.kind === 'sent' ? 'Sent' : 'Not sent'
  const note = phase.kind === 'sent' ? phase.note : phase.kind === 'problem' ? phase.message : listening ? talk.listeningProblem : null
  return (
    <div className={cn('pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4', atBottom ? 'bottom-[84px]' : 'top-[60px]')}>
      {/* What happened, said once; the words as they come aren't. */}
      <p role="status" className="sr-only">
        {phase.kind === 'sent' ? phase.note : note ? `${title}. ${note}` : title}
      </p>
      <div aria-hidden="true" className="flex w-[420px] max-w-full items-center gap-3 rounded-[42px] bg-floating px-[18px] py-3 shadow-float">
        <PillIcon kind={phase.kind} />
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <p className="truncate text-[12px] font-semibold text-secondary-ink">{title}</p>
          {note ? (
            <p className={phase.kind === 'sent' ? 'text-[13px] text-ink' : 'text-[13px] text-danger'}>{note}</p>
          ) : listening ? (
            <>
              <div className="relative flex min-h-[18px] items-center">
                {talk.words === '' ? <Levels levels={talk.levels} /> : <Words words={talk.words} />}
              </div>
              <p className="text-[11px] text-secondary-ink">{keyName === '' ? 'Let go to send · Esc cancels' : `Let go of ${keyName} to send · Esc cancels`}</p>
            </>
          ) : (
            <Words words={talk.words} />
          )}
        </div>
      </div>
    </div>
  )
}

function PillIcon({ kind }: { kind: string }) {
  switch (kind) {
    case 'sending':
      return <LoaderCircle className="size-4 shrink-0 animate-spin text-secondary-ink" />
    case 'sent':
      return <CircleCheck className="size-[18px] shrink-0 text-ink" />
    case 'problem':
      return <CircleAlert className="size-[18px] shrink-0 text-danger" />
    default:
      return (
        <span className="relative shrink-0">
          <Mic className="size-4 text-ink" />
          <span className="absolute -top-[3px] -right-1 size-[7px] rounded-full bg-danger" />
        </span>
      )
  }
}

/**
 * Everything you said, up to four lines with the newest always in view; older ones fade out at the
 * top. All of it is laid out: cut to its last letters, the text would wrap anew at every word.
 */
function Words({ words }: { words: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [isLong, setLong] = useState(false)
  useLayoutEffect(() => {
    const shown = box.current
    if (!shown) return
    shown.scrollTop = shown.scrollHeight
    setLong(shown.scrollHeight > shown.clientHeight)
  }, [words])
  return (
    <div ref={box} className={cn('max-h-20 w-full overflow-hidden', isLong && '[mask-image:linear-gradient(transparent,black_24px)]')}>
      <p className="text-[14px] leading-5 break-words text-ink">{words}</p>
    </div>
  )
}

function Levels({ levels }: { levels: readonly number[] }) {
  const shown = levels.slice(-pillBars)
  const bars = [...new Array<number>(pillBars - shown.length).fill(0), ...shown]
  return (
    <span className="flex h-[18px] min-w-0 flex-1 items-center justify-end gap-[2.5px] overflow-hidden opacity-80 motion-reduce:invisible">
      {bars.map((level, index) => (
        <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: `${Math.max(3, 18 * barHeight(level))}px` }} />
      ))}
    </span>
  )
}
