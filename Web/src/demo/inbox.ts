/**
 * Port of HermesKit/Stores/Demo+Inbox.swift: the demo's Inbox, three results across Atlas and Ops,
 * one unread. The Home gateway's Bots have an empty one. Nothing leaves the page; a reply gets a
 * made-up answer.
 */
import type { Opened } from '@/model/chat/botChat'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { resultId, routineInbox, type InboxBackend, type InboxResult } from '@/model/routines/inbox'
import { routineGroups } from '@/model/routines/groups'
import { registerDemo } from '@/demo/registry'

const papers = 'Two worth reading:\n\n1. **Faster HNSW rebuilds**: cuts index rebuild time by half.\n2. **Filtered search without a second index**: fits how we filter by team.'
const quiet = 'Nothing new worth your time today. One survey of quantization methods, but it covers what we already use.'
const restored = 'Restored 2.3 GB in 4 minutes. All 48 tables open and the row counts match production.'
const ask = 'Find new papers on vector search from the last day.'
const answer = 'Picking this up from the run. I’ll look into it and tell you here.'

const said = (role: string, text: string): HistoryMessage => ({ role, text, reactions: [] })

export class DemoInbox implements InboxBackend {
  results: InboxResult[]
  private transcripts: Map<string, HistoryMessage[]>

  constructor(
    now: number,
    /** How long a reply takes; tests make it quick. */
    private readonly delay = 1200
  ) {
    const hours = (count: number) => now + count * 3_600_000
    const result = (profile: string, sessionId: string, routineId: string, routineName: string, delivered: number, preview: string, unread: boolean): InboxResult => ({
      profile,
      sessionId,
      routineId,
      routineName,
      delivered,
      preview,
      unread,
      running: false
    })
    this.results = [
      result('atlas', 'papers-1', 'papers', 'New papers on vector search', hours(-4), papers, true),
      result('atlas', 'papers-0', 'papers', 'New papers on vector search', hours(-28), quiet, false),
      result('ops', 'backups-1', 'backups', 'Verify last night’s backups', hours(-41), restored, false)
    ]
    this.transcripts = new Map([
      ['papers-1', [said('user', ask), said('assistant', papers)]],
      ['papers-0', [said('user', ask), said('assistant', quiet)]],
      ['backups-1', [said('user', 'Restore last night’s database backup to the scratch server.'), said('assistant', restored)]]
    ])
  }

  async list(profile: string) {
    return this.results.filter((result) => result.profile === profile).map((result) => ({ ...result }))
  }

  async mark(result: InboxResult, read: boolean) {
    this.results = this.results.map((item) => (resultId(item) === resultId(result) ? { ...item, unread: !read } : item))
  }

  async messages(result: InboxResult) {
    return [...(this.transcripts.get(result.sessionId) ?? [])]
  }

  async attach(result: InboxResult): Promise<Opened> {
    return {
      sessionId: result.sessionId,
      storedId: result.sessionId,
      history: [...(this.transcripts.get(result.sessionId) ?? [])],
      running: false,
      historyOmitted: false,
      inflight: null,
      openRequests: [],
      info: null,
      todoState: null,
      pendingConnection: null,
      replayEpoch: null,
      lastSequence: null,
      queue: null
    }
  }

  async submit(text: string, sessionId: string) {
    // A Bot takes a moment, so the reply shows as running first.
    await new Promise((resolve) => setTimeout(resolve, this.delay))
    this.transcripts.set(sessionId, [...(this.transcripts.get(sessionId) ?? []), said('user', text), said('assistant', answer)])
    return answer
  }

  async detach() {}
}

registerDemo((model, { now }) => {
  const demo = new DemoInbox(now)
  const inbox = routineInbox(model)
  inbox.backend = demo
  const groups = routineGroups(model)
  const profiles = new Set(groups.map((group) => group.list.profile))
  inbox.adopt(
    demo.results.filter((result) => profiles.has(result.profile)),
    profiles
  )
  for (const group of groups) group.list.offersInbox = true
})
