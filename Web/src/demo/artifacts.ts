/**
 * The demo's artifacts, made up and kept only in memory: Atlas's launch board, which its routine looks after, and
 * its signups, which ask for a site; and Scribe's press list, shown in the launch room. The board has a button that
 * asks Atlas something. Ask Atlas for a list or another artifact yourself, and it makes one while you watch. There's
 * no database: each answers exactly the SQL its own page says (`artifactPages.ts`).
 */
import type { ArtifactStatement } from '@shared/artifactFrame'
import { boardAsk, boardPage, boardSQL, brokenPage, pressPage, pressSQL, readingPage, readingSQL, signupsPage, signupsSite, signupsSQL } from '@/demo/artifactPages'
import { registerDemo } from '@/demo/registry'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { Artifact } from '@/model/artifacts/artifact'
import { artifactsOf, showDemoArtifacts } from '@/model/artifacts/Artifacts'
import { type ArtifactCopy, LastAnswers } from '@/model/artifacts/copies'
import type { ArtifactRevisions, ArtifactSource } from '@/model/artifacts/source'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { DemoStep } from '@/model/chat/threadDemo'

type Row = Record<string, string | number>

interface DemoArtifact {
  about: Artifact
  page: string
  rows: Row[]
  /** What each of its page's statements does, by its SQL: the rows it reads, or how it changes one. */
  reads: Record<string, (rows: Row[]) => Row[]>
  writes: Record<string, (row: Row, value: string | number) => void>
}

const artifact = (id: string, name: string, icon: Artifact['icon'], madeAt: number, more: Partial<Artifact> = {}): Artifact => ({
  id,
  name,
  icon,
  madeAt,
  updatedAt: madeAt,
  by: { who: 'bot' },
  pageRevision: 1,
  dataRevision: '1',
  needs: 1,
  isPinned: false,
  wakesBot: false,
  sites: [],
  runs: [],
  ...more
})

const cards: Array<[title: string, note: string, place: number]> = [
  ['Send press list', 'Today', 0],
  ['App Store pictures', 'Today', 0],
  ['Pricing page', 'Needs you', 0],
  ['Thank-you note', 'Friday', 0],
  ['Launch post', 'Scribe, draft 3', 1],
  ['Demo film', 'You', 1],
  ['Search on staging', 'Forge', 1],
  ['Name the launch day', 'Monday', 2],
  ['Book the call with Sam', 'Monday', 2]
]

const signups = [9, 11, 8, 10, 12, 13, 13, 11, 13, 8, 10, 14, 25, 21]

const people: Array<[name: string, outlet: string, sent: number]> = [
  ['Noor Visser', 'The Search Letter', 1],
  ['Tomás Reis', 'Tools Weekly', 1],
  ['Hana Ito', 'Docs & Co', 0],
  ['Sam Okafor', 'Small Teams', 0],
  ['Lea Brandt', 'The Launch Post', 0]
]

const papers: Array<[title: string, about: string]> = [
  ['Faster HNSW rebuilds', 'Cuts the time to build an index in half.'],
  ['Filtered search without a second index', 'Fits how we filter by team.'],
  ['When small vectors are enough', 'A quarter of the storage, and nearly the same answers.']
]

const readingList = (now: number): DemoArtifact => ({
  about: artifact('reading-list', 'Reading list', 'list', now),
  page: readingPage,
  rows: papers.map(([title, about], index) => ({ id: index + 1, title, about, done: 0 })),
  reads: { [readingSQL.read]: (rows) => [...rows].sort((left, right) => Number(left.done) - Number(right.done) || Number(left.id) - Number(right.id)) },
  writes: { [readingSQL.finish]: (row, done) => (row.done = done) }
})

function answered({ reads, rows }: DemoArtifact, sql: string) {
  const read = reads[sql](rows)
  return { columns: Object.keys(read[0] ?? {}), rows: read.map((row) => Object.values(row)), changes: 0, last_id: null }
}

/** One Bot's, as its gateway would answer for them. */
class DemoArtifacts implements ArtifactSource {
  private readonly deleted = new Map<string, string>()
  private readonly heard = new Set<(revisions: ArtifactRevisions) => void>()

  constructor(private readonly all: DemoArtifact[]) {}

  private find(id: string): DemoArtifact {
    const found = this.all.find(({ about }) => about.id === id)
    if (!found) throw new GatewayHTTPFailure(404, 'That artifact was deleted.', null)
    return found
  }

  private get revisions(): ArtifactRevisions {
    return {
      known: new Map(this.all.map(({ about }) => [about.id, JSON.stringify(about)])),
      data: new Map(this.all.map(({ about }) => [about.id, about.dataRevision])),
      tabs: 0
    }
  }

  private put(found: DemoArtifact, change: Partial<Artifact>) {
    found.about = { ...found.about, ...change }
    this.said()
  }

  private said() {
    this.heard.forEach((heard) => heard(this.revisions))
  }

  add(made: DemoArtifact) {
    if (this.all.some(({ about }) => about.id === made.about.id)) return
    this.all.push(made)
    this.deleted.delete(made.about.id)
    this.said()
  }

  async list() {
    return { artifacts: this.all.map(({ about }) => about), deleted: new Map(this.deleted), tabs: [], canWake: true }
  }

  async one(id: string) {
    const { about, page } = this.find(id)
    return { artifact: about, page }
  }

  async ask(id: string, statements: ArtifactStatement[]) {
    const found = this.find(id)
    const was = found.about.dataRevision
    const answers = statements.map(([sql, params]) => {
      if (sql in found.reads) return answered(found, sql)
      const [value, row] = params as [string | number, number]
      found.rows = found.rows.map((each) => {
        if (each.id !== row) return each
        const changed = { ...each }
        found.writes[sql](changed, value)
        return changed
      })
      this.put(found, { updatedAt: Date.now(), by: { who: 'you' }, dataRevision: String(Number(found.about.dataRevision) + 1) })
      return { columns: [], rows: [], changes: 1, last_id: null }
    })
    return { answers, was, now: found.about.dataRevision }
  }

  async choose(id: string, choice: Parameters<ArtifactSource['choose']>[1]) {
    const found = this.find(id)
    if ('pinned' in choice) this.put(found, { isPinned: choice.pinned })
    else if ('wake' in choice) this.put(found, { wakesBot: choice.wake })
    else this.put(found, { sites: found.about.sites.map((site) => (site.host === choice.site.host ? { ...site, state: choice.site.allowed ? 'allowed' : 'refused' } : site)) })
    return found.about
  }

  async remove(id: string) {
    const found = this.find(id)
    this.all.splice(this.all.indexOf(found), 1)
    this.deleted.set(id, found.about.name)
    this.said()
  }

  async opened() {}

  /** Each as a device keeps it, which is all there is with the link down (`?demo-link-down`). */
  get kept(): { list: Artifact[]; readAt: number } {
    return { list: this.all.map(({ about }) => about), readAt: Date.now() }
  }

  copy(id: string): ArtifactCopy | null {
    const found = this.all.find(({ about }) => about.id === id)
    if (!found) return null
    const answers = new LastAnswers()
    for (const sql of Object.keys(found.reads)) answers.keep([[sql, null]], [answered(found, sql)])
    return { version: 1, artifact: found.about, page: found.page, answers: answers.all, at: found.about.updatedAt }
  }

  follow(heard: (revisions: ArtifactRevisions) => void) {
    this.heard.add(heard)
    heard(this.revisions)
    return () => void this.heard.delete(heard)
  }
}

/** Atlas reads its guide, takes a moment over the page, and shows it. */
const makingScript: DemoStep[] = [
  [0.3, 'thinking.delta', { text: '(¬‿¬) pondering...' }],
  [0.6, 'tool.start', { tool_id: 'demo-guide', name: 'skill_view', context: 'usual-bot:artifacts', args: { name: 'usual-bot:artifacts' } }],
  [0.4, 'tool.complete', { tool_id: 'demo-guide' }],
  [0.3, 'tool.generating', { name: 'tool_call' }],
  [3.5, 'tool.start', { tool_id: 'demo-make', name: 'make_artifact', context: 'Reading list', args: { id: 'reading-list', name: 'Reading list', icon: 'list', open: true } }],
  [1.6, 'tool.complete', { tool_id: 'demo-make', name: 'make_artifact' }],
  [1.0, 'message.delta', { text: 'It’s ready, with the three papers worth your time this week. Tick one off when you’ve read it.' }],
  [0.3, 'message.complete', {}]
]

/** What Atlas says to the board's own question. */
const nextScript: DemoStep[] = [
  [0.3, 'thinking.delta', { text: '(¬‿¬) pondering...' }],
  [1.6, 'message.delta', { text: 'The pricing page. It’s the one card that waits for you: once the prices are settled, ' }],
  [0.4, 'message.delta', { text: 'the launch post and the press list can both go out.' }],
  [0.3, 'message.complete', {}]
]

const asksForOne = /\b(artifact|dashboard|tracker|board|list)\b/i

function showAtlas(model: GatewayModel, source: DemoArtifacts) {
  const atlas = model.thread('atlas')
  // A session of its own: what its tools do is heard by session.
  atlas.sessionId = 'demo-atlas'
  atlas.demoAnswers = (asked) => {
    if (asked === boardAsk) {
      atlas.playDemoScript(nextScript)
      return true
    }
    if (!asksForOne.test(asked)) return false
    atlas.playDemoScript(makingScript, (type, payload) => {
      if (type === 'tool.complete' && payload.name === 'make_artifact') source.add(readingList(Date.now()))
      model.events.emit('event', { type, session_id: 'demo-atlas', payload } as GatewayEvent)
    })
    return true
  }
}

registerDemo((model, { scene, ago, flags }) => {
  const day = 24 * 60
  const atlas = new DemoArtifacts([
    {
      about: artifact('launch-board', 'Launch board', 'board', ago(13), { isPinned: true, updatedAt: ago(4), by: { who: 'routine', name: 'Launch check' }, runs: [{ at: ago(4), name: 'Launch check' }] }),
      page: flags.has('demo-broken-artifact') ? brokenPage : boardPage,
      rows: cards.map(([title, note, place], index) => ({ id: index + 1, title, note, place })),
      reads: { [boardSQL.read]: (rows) => rows },
      writes: { [boardSQL.move]: (row, place) => (row.place = place) }
    },
    {
      about: artifact('signups', 'Signups', 'chart', ago(10), { sites: [{ host: signupsSite, why: 'the number of people on your site now', state: 'asked' }] }),
      page: signupsPage,
      rows: signups.map((count, index) => ({ day: new Date(ago((signups.length - 1 - index) * day)).toISOString().slice(0, 10), count })),
      reads: { [signupsSQL.read]: (rows) => rows },
      writes: {}
    }
  ])
  const scribe = new DemoArtifacts([
    {
      about: artifact('press-list', 'Press list', 'table', ago(31)),
      page: pressPage,
      rows: people.map(([name, outlet, sent], index) => ({ id: index + 1, name, outlet, sent })),
      reads: { [pressSQL.read]: (rows) => rows },
      writes: { [pressSQL.send]: (row, sent) => (row.sent = sent) }
    }
  ])
  const bots = new Map<string, DemoArtifacts>(scene === 'work' ? [['atlas', atlas], ['scribe', scribe]] : [])
  showDemoArtifacts(
    model,
    (profile) => {
      let source = bots.get(profile)
      if (!source) bots.set(profile, (source = new DemoArtifacts([])))
      return source
    },
    {
      load: async (key) => {
        const [, profile, id] = key.split('/')
        return bots.get(profile)?.copy(id) ?? null
      },
      save: async () => {},
      delete: async () => {}
    }
  )
  artifactsOf(model).restore(Object.fromEntries([...bots].map(([profile, source]) => [profile, source.kept])))
  artifactsOf(model).follow()
  if (scene === 'work') showAtlas(model, atlas)
})
