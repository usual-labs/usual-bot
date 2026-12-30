/** Tutor's side chats: one going on, and one whose summary went to the main chat. */
import { registerDemo } from '@/demo/registry'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { sideChatId } from '@/model/sideChats/sideChat'

const said = (role: 'user' | 'assistant', text: string, at: number): HistoryMessage => ({ role, text, timestamp: at / 1000, reactions: [] })

registerDemo((model, { scene, ago }) => {
  if (scene !== 'work') return
  const chat = (tag: string, name: string, started: number, line: string, addedAt?: number) => ({ id: sideChatId(`demo-${tag}`), bot: 'tutor', name, tag, startedAt: ago(started), lastActive: ago(started - 1), line, ...(addedAt === undefined ? {} : { addedAt: ago(addedAt) }) })
  model.sideChats.showDemo([
    {
      chat: chat('0000000a', 'When it’s “de” and when “het”', 12, 'Most words take “de”. Small things ending in -je always take “het”.'),
      state: ThreadState.fromHistory(
        [said('user', 'When is it “de” and when “het”?', ago(12)), said('assistant', '**Most words take “de”:** people, plurals, most trees and fruit.\n\n- Small things ending in **-je** always take “het”: *het kopje*\n- So do languages: *het Nederlands*\n\nFor the rest, learn the word with its article.', ago(11))],
        false
      )
    },
    {
      chat: chat('0000000b', 'A trip to Utrecht', 1500, 'Ask for “een retourtje Utrecht” at the desk.', 1490),
      state: ThreadState.fromHistory([said('user', 'How do I buy a train ticket in Dutch?', ago(1500)), said('assistant', 'Ask for “een retourtje Utrecht” at the desk. It’s a return ticket.', ago(1499))], false)
    }
  ])
})
