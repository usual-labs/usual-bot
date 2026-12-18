/**
 * Port of HermesKit/Stores/Demo+FreshChat.swift: Atlas was started over once, twelve days ago, so
 * its profile lists one earlier chat to read and its chat opens under a "New chat" line. Atlas is
 * idle with nothing waiting, so New Chat works there too.
 */
import { registerDemo } from '@/demo/registry'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { demoEarlierChats } from '@/model/chat/freshChat'
import { ThreadState } from '@/model/chat/threadState'

const atlasEarlierId = 'demo-earlier-atlas'

registerDemo((model, { scene, ago }) => {
  if (scene !== 'work') return
  const ended = ago(12 * 1440)
  const started = ended - 3 * 86_400_000
  const earlier: EarlierChat = { id: atlasEarlierId, endedAt: ended, startedAt: started, preview: 'Postgres full-text search is enough until about a million pages.' }
  const lines: Array<[string, string]> = [
    ['user', 'What should we use for docs search? We have about 40,000 pages.'],
    ['assistant', 'At 40,000 pages, **Postgres full-text search** is enough. You already run Postgres, it needs no new service, and it stays fast well past your size.'],
    ['user', 'When would we outgrow it?'],
    ['assistant', 'Postgres full-text search is enough until about a million pages, or once you want search by meaning rather than by words. Then a vector store is worth a look.']
  ]
  const step = (ended - started) / lines.length
  const history = lines.map(([role, text], index) => ({ role, text, timestamp: (started + step * index) / 1000, reactions: [] }))
  demoEarlierChats.set(atlasEarlierId, ThreadState.fromHistory(history, false).items)
  chatKeeps(model).setEarlier('atlas', [earlier])
})
