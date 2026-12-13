/**
 * Port of HermesKit/Stores/Demo+RichReplies.swift and Demo+TappableText.swift: Atlas's reply that
 * shows what a reply can hold beyond words (a diagram, maths, JSON to open as a tree, links with
 * previews, and the pages its searches found as Sources), and Ops's reply with a date, an address,
 * a phone number and a file path to act on. All made up.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import type { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage, ToolStep } from '@/model/chat/transcriptItem'
import type { WebSource } from '@/model/chat/webSources'

/** Atlas's comparison turn searches twice; these are its calls' IDs (`atlasChat`). */
export const pricingSearch = 'demo-search-pricing'
export const limitsSearch = 'demo-search-limits'
const fusionSearch = 'demo-search-fusion'
const fusionRead = 'demo-read-fusion'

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

There's more on fusion in [this write-up on hybrid search](${hybridURL}), and the trial's numbers will show on ${statsURL}.`

/** You ask how the trial's search would work; Atlas searches, reads two pages and answers. */
export const richRepliesTurn: HistoryMessage[] = [
  { role: 'user', text: 'How would docs search route a question, and how should we rank what it finds?', reactions: [] },
  { role: 'tool', name: 'web_search', context: 'hybrid search reciprocal rank fusion', toolCallId: fusionSearch, args: { query: 'hybrid search reciprocal rank fusion' }, reactions: [] },
  { role: 'tool', name: 'web_extract', context: hybridURL, toolCallId: fusionRead, args: { urls: [hybridURL, rrfURL] }, reactions: [] },
  { role: 'assistant', text: reply, reactions: [] }
]

const demoSources: Record<string, WebSource[]> = {
  [pricingSearch]: [
    {
      url: 'https://vectors.example.org/pgvector-qdrant-turbopuffer',
      title: 'pgvector, Qdrant and Turbopuffer, priced for a small team',
      excerpt:
        'For an index under 100k documents, pgvector costs nothing beyond the Postgres you already run, but building an HNSW index competes with your app for the same database. Qdrant Cloud’s smallest cluster starts around $40 a month. Turbopuffer bills for object storage and queries, which at 40k pages comes to a few dollars.'
    },
    { url: 'https://turbopuffer.example.com/pricing', title: 'Pricing', excerpt: 'Pay for what you store and query. Storage from $0.33 per GB a month.' }
  ],
  [limitsSearch]: [
    {
      url: 'https://turbopuffer.example.com/docs/limits',
      title: 'Limits',
      excerpt: 'Namespaces hold up to 200M documents each. Writes are batched, and a write is searchable within about a second.'
    }
  ],
  [fusionSearch]: [
    { url: hybridURL, title: 'Hybrid search, explained', excerpt: 'Keyword search finds exact terms; vector search finds meaning. Fusing them…' },
    { url: rrfURL, title: 'Reciprocal Rank Fusion outperforms Condorcet', excerpt: 'A simple method for combining the document rankings from multiple systems.' }
  ],
  [fusionRead]: [
    {
      url: hybridURL,
      title: 'Hybrid search, explained',
      excerpt:
        'Keyword search finds exact terms; vector search finds meaning. Fusing them gets both. Reciprocal rank fusion needs no tuning beyond one constant, k, usually 60: each list contributes 1 / (k + rank) for every document it returns, and the sums decide the final order. Because it uses ranks rather than scores, it doesn’t matter that the two searches score on different scales.'
    },
    {
      url: rrfURL,
      title: 'Reciprocal Rank Fusion outperforms Condorcet',
      excerpt:
        'We show that RRF, a simple method for combining the document rankings from multiple IR systems, consistently yields better results than any individual system, and better results than the standard method Condorcet Fuse.'
    }
  ]
}

/** What the searches found and the pages Atlas read, which history doesn't keep: a live turn has them from its tool results. */
export function addDemoSources(state: ThreadState) {
  state.items = state.items.map((item) => {
    if (item.content.kind !== 'activity' || !item.content.steps.some((step) => step.id in demoSources)) return item
    const steps: ToolStep[] = item.content.steps.map((step) => (step.id in demoSources ? { ...step, sources: demoSources[step.id] } : step))
    return { ...item, content: { kind: 'activity', steps } }
  })
}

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
