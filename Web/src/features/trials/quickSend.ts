/**
 * Port of UsualUI/QuickMessage/QuickMessageView+Sending.swift and QuickSend.swift, in the main
 * window for the ⌥Space panel: waits for the Bot's chat to open, sends, and follows the reply.
 */
import type { PanelReply } from '@/features/trials/desk'
import type { Attachment } from '@/model/chat/attachment'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomIdOf } from '@/model/rooms/room'
import { replyText } from '@/model/voice/callThread'
import { stopwatch, watch } from '@/model/watch/watch'

const openMs = 15_000

type Subscribe = (listener: () => void) => () => void

/** Waits for `ready` as the model changes, not by the clock: the main window is often hidden then, and its timers come once a second. */
function until(ready: () => boolean, sources: Subscribe[], ms: number): Promise<void> {
  if (ready()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      stops.forEach((stop) => stop())
      resolve()
    }
    const timer = setTimeout(done, ms)
    const stops = sources.map((subscribe) => subscribe(() => ready() && done()))
  })
}

/**
 * Sends `text` to `contact` and tells `heard` how it goes, until the reply is done. Returns the way
 * to stop following; the message and its reply go on in the chat.
 */
export function quickSend(gateway: GatewayModel, contact: Contact, text: string, pictures: Attachment[], heard: (reply: PanelReply) => void): () => void {
  let stopped = false
  const stops: Array<() => void> = []
  const ms = stopwatch()
  const tell = (reply: PanelReply) => {
    if (!stopped) heard(reply)
  }
  const failed = (words: string) => {
    watch('panel.not_sent', { ms: ms() })
    tell({ state: 'failed', words })
  }

  const toRoom = async () => {
    if (pictures.length > 0) return failed('Rooms take text only. Pick a Bot to send a picture.')
    const room = gateway.room(contact.id)
    if (room) await until(() => room.canSend || stopped, [room.subscribe, gateway.subscribe], openMs)
    if (stopped) return
    if (!room?.canSend) return failed(`${contact.name} didn’t open in time, so this didn’t send.`)
    room.send(text)
    watch('panel.sent', { ms: ms(), to: 'room' })
    // A room's answers come from whichever Bots choose to: they're in the room.
    tell({ state: 'done', text: '' })
  }

  const toBot = async () => {
    gateway.openThread(contact)
    const thread = gateway.thread(contact)
    if (!thread.canSend) tell({ state: 'opening' })
    await until(() => thread.canSend || thread.canHold || thread.phase === 'failed' || stopped, [thread.subscribe, gateway.subscribe], openMs)
    if (stopped) return
    if (!thread.canSend && !thread.canHold) return failed(thread.failure ?? `${contact.name}’s chat didn’t open in time, so this didn’t send.`)
    const held = !thread.canSend
    if (held && pictures.length > 0) return failed('You’re offline, and a picture can’t wait to send. Try again once Usual Bot reconnects.')
    const start = thread.state.items.length
    const busy = thread.state.isRunning
    const sent = stopwatch()
    if (!(await thread.sendWithAttachments(text, pictures))) return failed(`${contact.name}’s chat couldn’t take this. Open the chat to see why.`)
    watch('panel.sent', { ms: ms(), to: 'bot', pictures: pictures.length || null, held: held || null, behind: busy || null })
    if (held) return tell({ state: 'held' })
    // The demo's Bots don't answer.
    if (gateway.isDemo) return tell({ state: 'done', text: '' })
    tell({ state: busy ? 'behind' : 'waiting' })
    let first = true
    let began = false
    const look = () => {
      const { items, draft, isRunning } = thread.state
      if (thread.needsYou) return tell({ state: 'needsYou' })
      // Behind a reply under way, yours joins the chat when its turn starts: what comes before it answers something else.
      const mine = items.findIndex((item, index) => index >= start && item.content.kind === 'user')
      if (mine < 0) return tell({ state: busy ? 'behind' : 'waiting' })
      began ||= isRunning
      const words = replyText({ items, draft }, mine + 1)
      if (words !== '' && first) {
        first = false
        watch('panel.first_words', { ms: sent() })
      }
      if (isRunning || !began) return tell(words === '' ? { state: 'waiting' } : { state: 'arriving', text: words })
      watch('panel.reply_done', { ms: sent(), chars: words.length })
      tell({ state: 'done', text: words })
      stop()
    }
    // `streaming` has the words as they come; the chat itself says when it starts and ends.
    stops.push(thread.subscribe(look), thread.streaming.subscribe(look))
    look()
  }

  const stop = () => {
    stopped = true
    stops.forEach((each) => each())
  }
  void (roomIdOf(contact.id) === null ? toBot() : toRoom()).catch((error: unknown) => failed(error instanceof Error ? error.message : 'It didn’t send. Try again.'))
  return stop
}
