/** What the main window last said (desk.ts), for a window's page, and the way to ask it for something. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { type FromMain, openDesk, type PanelReply, type PanelState, type PillState, type ToMain } from '@/features/trials/desk'
import type { TrialRun } from '@/model/watch/trials'

export interface DeskView {
  panel: PanelState | null
  runs: TrialRun[] | null
  pill: PillState | null
  /** The last message's, with the chat it's in. */
  reply: { id: string; path: string; reply: PanelReply } | null
  say: (message: ToMain) => void
}

export function useDesk(): DeskView {
  const [heard, setHeard] = useState<Omit<DeskView, 'say'>>({ panel: null, runs: null, pill: null, reply: null })
  const desk = useRef<ReturnType<typeof openDesk<'others'>> | null>(null)
  useEffect(() => {
    let answered = false
    const opened = openDesk('others', (message: FromMain) => {
      answered = true
      setHeard((before) => {
        if (message.is === 'panel') return { ...before, panel: message.panel }
        if (message.is === 'trials') return { ...before, runs: message.runs }
        if (message.is === 'pill') return { ...before, pill: message.pill }
        return { ...before, reply: { id: message.id, path: message.path, reply: message.reply } }
      })
    })
    desk.current = opened
    // The main window may still be loading: asked again until it answers.
    const ask = () => !answered && opened.say({ to: 'main', do: 'hello' })
    ask()
    const again = setInterval(ask, 1_000)
    return () => {
      clearInterval(again)
      opened.close()
    }
  }, [])
  const say = useCallback((message: ToMain) => desk.current?.say(message), [])
  return { ...heard, say }
}
