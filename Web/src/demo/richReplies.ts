/**
 * Port of HermesKit/Stores/Demo+RichReplies.swift and Demo+TappableText.swift: Atlas's reply that
 * shows what a reply can hold beyond words (a diagram, maths, JSON to open as a tree, links, a post on X), and Ops's reply with a date, an address,
 * a phone number and a file path to act on. All made up.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { demoXPostAddress } from '@/model/chat/xPost'

const hybridURL = 'https://search.example.org/hybrid-search'
const statsURL = 'https://docs.example.com/search/stats'
const rrfURL = 'https://papers.example.org/reciprocal-rank-fusion'

const reply = `Here's how a question would flow once the trial is on:

\`\`\`mermaid
flowchart LR
    Q[Question] --> E[Embed it]
    E --> T{Turbopuffer}
    T -- under 300 ms --> R[Rank]
    T -- error or slow --> F[Old search]
    F --> R
    R --> A[Results]
\`\`\`

To rank, I'd blend keyword and vector results with reciprocal rank fusion, where $r_i(d)$ is a page's rank in list $i$ and $k$ keeps the top few from swamping the rest:

$$
\\mathrm{RRF}(d) = \\sum_{i} \\frac{1}{k + r_i(d)}
$$

With $k = 60$, a page that comes first in both lists scores $\\tfrac{2}{61} \\approx 0.033$.

The settings I'd start the trial with:

\`\`\`json
{
  "index": "docs",
  "fusion": { "method": "rrf", "k": 60 },
  "fallback": { "after_ms": 300, "to": "legacy" },
  "sections": ["guides", "api", "changelog"],
  "reindex": { "nightly": true, "at": "02:00" }
}
\`\`\`

There's more on fusion in [this write-up on hybrid search](${hybridURL}), and the trial's numbers will show on ${statsURL}. Another team posted how their move went: ${demoXPostAddress}`

/** You ask how the trial's search would work; Atlas searches, reads two pages and answers. */
export const richRepliesTurn: HistoryMessage[] = [
  { role: 'user', text: 'How would docs search route a question, and how should we rank what it finds?', reactions: [] },
  { role: 'tool', name: 'web_search', context: 'hybrid search reciprocal rank fusion', toolCallId: 'demo-search-fusion', args: { query: 'hybrid search reciprocal rank fusion' }, reactions: [] },
  { role: 'tool', name: 'web_extract', context: hybridURL, toolCallId: 'demo-read-fusion', args: { urls: [hybridURL, rrfURL] }, reactions: [] },
  { role: 'assistant', text: reply, reactions: [] }
]

/** Ops books a visit to swap db-1's disk. A made-up address, and a number from the range kept for fiction. */
/** The checklist Ops's reply names, for its path's Open. */
const checklistPath = '/Users/Shared/Ops/db-1-disk-swap.txt'
registerDemoFile(checklistPath, async () =>
  new Blob(['db-1 disk swap\n\n- Fail over reads to db-2 the evening before\n- Badge in at the front desk with ID\n- Swap the replica disk in bay 3 only\n- Check the RAID rebuild before leaving\n'], { type: 'text/plain' })
)

export const tappableTextTurn: HistoryMessage[] = [
  { role: 'user', text: 'Can someone swap the failing disk in db-1 this week?', reactions: [] },
  {
    role: 'assistant',
    text: `Booked. The data centre can swap it **next Thursday at 10:00 AM**, at 1200 Harbor Road, Oakland, CA 94607. If you're running late, their front desk is on (415) 555-0142.

I left the visit checklist in ${checklistPath}, and \`/var/lib/postgresql\` stays untouched: the swap is on the replica's disk.`,
    reactions: []
  }
]
