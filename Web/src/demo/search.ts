/**
 * Port of HermesKit/Stores/Demo+Search.swift's `results` and Demo.swift's `gatewaySearch.fetch`:
 * the demo's pretend gateway search. Ledger's chat holds only its last message (`src/demo/chats.ts`
 * holds the rest back), and searching "Hetzner" finds an older one that opening the result loads.
 */
import { ledgerEarlier } from '@/demo/chatScenes'
import { registerDemo } from '@/demo/registry'
import type { GatewaySearchResult } from '@/model/search/gatewaySearch'
import { messageSearcher } from '@/model/search/MessageSearcher'
import { fold, MessageSearch } from '@/model/search/messageSearch'
import { plainMessage } from '@/model/chat/attachment'

/** `GET /api/sessions/search` for one profile: Ledger's Hetzner message, its matches marked as FTS5 marks them, when it holds every word of the query. */
export function demoSearchResults(profile: string, query: string): GatewaySearchResult[] {
  const search = MessageSearch.parse(query)
  const message = ledgerEarlier[1]?.text
  if (profile !== 'ledger' || !search || !message || !search.matches(fold(plainMessage(message)))) return []
  const words = message.split(' ').map((word) => {
    const folded = fold(word)
    return search.words.some((part) => folded.includes(part)) ? `>>>${word}<<<` : word
  })
  return [{ sessionId: 'demo-ledger', lineageRoot: 'demo-ledger', role: 'assistant', snippet: words.join(' ') }]
}

registerDemo((model, { scene }) => {
  if (scene !== 'work') return
  messageSearcher(model).gatewaySearch.fetch = async (profile, query) => {
    // A gateway takes a moment, so "Searching older messages" shows.
    await new Promise((resolve) => setTimeout(resolve, 900))
    return demoSearchResults(profile, query)
  }
})
