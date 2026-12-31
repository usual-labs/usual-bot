/** A Bot's artifacts and one on screen, against a gateway that's a script (src/model/artifacts). */
import { type ArtifactPageMessage, type ArtifactStatement, artifactVersion } from '@shared/artifactFrame'
import { describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { type Artifact, parseArtifact } from '@/model/artifacts/artifact'
import { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { type ArtifactCopies, type ArtifactCopy, LastAnswers } from '@/model/artifacts/copies'
import { readPagePrompt } from '@/model/artifacts/pagePrompt'
import type { ArtifactRevisions, ArtifactSource, WaitingTab } from '@/model/artifacts/source'
import { widgetSent } from '@/model/chat/widgetIntent'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

const board = (changes: Record<string, unknown> = {}): Artifact =>
  parseArtifact({ id: 'launch-board', name: 'Launch board', icon: 'board', made_at: 1000, updated_at: 1000, page_revision: 1, data_revision: 'd1', sites: [], runs: [], ...changes })!

/** A gateway with one Bot's artifacts, whose link can go. */
class Fake implements ArtifactSource {
  artifacts: Artifact[] = [board()]
  gone = new Map<string, string>()
  tabs: WaitingTab[] = []
  pages = new Map([['launch-board', '<p>One</p>']])
  data = 'd1'
  isOnline = true
  asked: Array<[string, boolean]> = []
  answer: (statements: ArtifactStatement[]) => Promise<unknown[]> = async () => [{ columns: ['n'], rows: [[1]] }]
  heard: ((revisions: ArtifactRevisions) => void) | null = null
  reads = 0

  async list() {
    this.reads += 1
    return { artifacts: this.artifacts, deleted: this.gone, tabs: this.tabs, canWake: true }
  }
  async one(id: string) {
    const artifact = this.artifacts.find((each) => each.id === id)
    if (!artifact) throw new GatewayHTTPFailure(404, 'Not found (HTTP 404)', { detail: 'This artifact was deleted.' })
    return { artifact, page: this.pages.get(id) ?? '' }
  }
  async ask(_id: string, statements: ArtifactStatement[], write: boolean) {
    this.asked.push([statements[0][0], write])
    const answers = await this.answer(statements)
    const was = this.data
    if (write) this.data = `${this.data}+`
    return { answers, was, now: this.data }
  }
  async choose(id: string, choice: object) {
    const now = { ...this.artifacts.find((each) => each.id === id)!, ...('pinned' in choice ? { isPinned: choice.pinned as boolean } : {}) }
    this.artifacts = this.artifacts.map((each) => (each.id === id ? now : each))
    return now
  }
  async remove(id: string) {
    this.gone.set(id, this.artifacts.find((each) => each.id === id)!.name)
    this.artifacts = this.artifacts.filter((each) => each.id !== id)
  }
  async opened() {}
  follow(heard: (revisions: ArtifactRevisions) => void) {
    this.heard = heard
    return () => (this.heard = null)
  }
  /** As the feed says it. */
  tell() {
    this.heard?.({ known: new Map(this.artifacts.map(({ id, pageRevision, updatedAt }) => [id, `${pageRevision}.${updatedAt}`])), data: new Map(this.artifacts.map(({ id }) => [id, this.data])), tabs: 0 })
  }
}

function bot(fake = new Fake(), kept = new Map<string, ArtifactCopy>()) {
  const copies = { load: async (key: string) => kept.get(key) ?? null, save: async (key: string, copy: ArtifactCopy) => void kept.set(key, copy), delete: async (key: string) => void kept.delete(key) } as unknown as ArtifactCopies
  const artifacts = new BotArtifacts({ gatewayId: 'g', profile: 'fable', source: () => (fake.isOnline ? fake : null), copies })
  const link = (isOnline: boolean) => {
    fake.isOnline = isOnline
    artifacts.linkMoved(isOnline, isOnline)
  }
  return { fake, artifacts, kept, link }
}

describe('a Bot’s artifacts', () => {
  it('are read once for all that show them, and again when something may have changed them', async () => {
    const { fake, artifacts } = bot()
    const stops = [artifacts.watch(), artifacts.watch()]
    await settle()
    artifacts.watch()()
    expect([fake.reads, artifacts.phase, artifacts.get('launch-board')?.name]).toEqual([1, 'ready', 'Launch board'])
    artifacts.mayHaveChanged()
    void artifacts.refresh()
    await settle()
    expect(fake.reads).toBe(3)
    stops.forEach((stop) => stop())
  })

  it('aren’t asked for of a Bot that has none, until something shows one', async () => {
    const { fake, artifacts } = bot()
    fake.artifacts = []
    artifacts.mayHaveChanged()
    expect(fake.reads).toBe(0)
    artifacts.watch()
    await settle()
    artifacts.want('launch-board', Date.now() + 60_000)
    await settle()
    artifacts.want('launch-board', 1000)
    expect(fake.reads).toBe(2)
  })

  it('stay as they were when a read fails, and say so when the plugin has none', async () => {
    const { fake, artifacts } = bot()
    await artifacts.refresh()
    fake.list = async () => Promise.reject(new GatewayHTTPFailure(502, 'Unreachable (HTTP 502)', null))
    await artifacts.refresh()
    expect([artifacts.phase, artifacts.list.length]).toEqual(['ready', 1])
    fake.list = async () => Promise.reject(new GatewayHTTPFailure(404, 'Not found (HTTP 404)', { detail: 'Not Found' }))
    await artifacts.refresh()
    expect(artifacts.phase).toBe('unsupported')
  })

  it('show a choice at once, and put it back when it’s refused', async () => {
    const { fake, artifacts } = bot()
    await artifacts.refresh()
    const choosing = artifacts.choose('launch-board', { pinned: true })
    expect(artifacts.get('launch-board')?.isPinned).toBe(true)
    await choosing
    fake.choose = async () => Promise.reject(new Error('no'))
    await expect(artifacts.choose('launch-board', { pinned: false })).rejects.toThrow('no')
    expect(artifacts.get('launch-board')?.isPinned).toBe(true)
  })

  it('are remembered as deleted, by name', async () => {
    const { artifacts } = bot()
    await artifacts.refresh()
    await artifacts.remove('launch-board')
    await settle()
    expect([artifacts.list, artifacts.deleted.get('launch-board')]).toEqual([[], 'Launch board'])
  })
})

describe('one on screen', () => {
  async function open(from = bot()) {
    const page = new ArtifactPage(from.artifacts, 'launch-board', { send: null, open: () => {} })
    const stop = page.start()
    await settle()
    const said: ArtifactPageMessage[] = []
    page.begin((message) => said.push(message))
    return { ...from, page, said, stop }
  }
  const ask = (id: number, sql: string, write = false) => ({ type: 'ask', id, statements: [[sql, null]] as ArtifactStatement[], write }) as const

  it('runs its page and answers it', async () => {
    const { page, said } = await open()
    expect(page.phase).toEqual({ kind: 'running', html: '<p>One</p>', revision: 1 })
    page.receive(ask(1, 'SELECT 1'))
    await settle()
    expect(said).toEqual([{ type: 'answer', id: 1, answers: [{ columns: ['n'], rows: [[1]] }] }])
  })

  it('lets nothing overtake a change', async () => {
    const { fake, page } = await open()
    const held: Array<() => void> = []
    fake.answer = () => new Promise((resolve) => held.push(() => resolve([{}])))
    for (const message of [ask(1, 'read 1'), ask(2, 'read 2'), ask(3, 'change', true), ask(4, 'read 3')]) page.receive(message)
    await settle()
    expect(fake.asked.map(([sql]) => sql)).toEqual(['read 1', 'read 2'])
    held.shift()!()
    await settle()
    expect(fake.asked).toHaveLength(2)
    held.shift()!()
    await settle()
    expect(fake.asked.map(([sql]) => sql)).toEqual(['read 1', 'read 2', 'change'])
    held.shift()!()
    await settle()
    expect(fake.asked.at(-1)).toEqual(['read 3', false])
  })

  it('hears a change someone else made, and not its own', async () => {
    const { fake, page, said } = await open()
    page.receive(ask(1, 'read'))
    await settle()
    page.receive(ask(2, 'change', true))
    await settle()
    fake.tell()
    expect(said.map(({ type }) => type)).toEqual(['answer', 'answer'])
    fake.data = 'by a routine'
    fake.tell()
    expect(said.at(-1)).toEqual({ type: 'changed' })
    // One it never heard of shows in its own change's answer.
    page.receive(ask(3, 'read'))
    await settle()
    fake.data = 'by another device'
    page.receive(ask(4, 'change', true))
    await settle()
    expect(said.slice(-2).map(({ type }) => type)).toEqual(['answer', 'changed'])
  })

  it('goes over to a page the Bot wrote again, and keeps the old one until then', async () => {
    const { fake, page, artifacts } = await open()
    const before = page.frameKey
    fake.artifacts = [board({ page_revision: 2 })]
    fake.pages.set('launch-board', '<p>Two</p>')
    await artifacts.refresh()
    expect(page.phase.kind).toBe('running')
    await settle()
    expect(page.phase).toEqual({ kind: 'running', html: '<p>Two</p>', revision: 2 })
    expect(page.frameKey).not.toBe(before)
  })

  it('waits while it’s made, and shows once it’s there', async () => {
    const from = bot()
    from.fake.artifacts = []
    from.artifacts.setMaking(new Set(['launch-board']))
    const { page, artifacts, fake } = await open(from)
    expect(page.phase.kind).toBe('making')
    fake.artifacts = [board()]
    artifacts.setMaking(new Set())
    await artifacts.refresh()
    await settle()
    expect(page.phase.kind).toBe('running')
  })

  it('is gone when it was deleted elsewhere', async () => {
    const { page, artifacts, fake } = await open()
    fake.artifacts = []
    fake.gone = new Map([['launch-board', 'Launch board']])
    await artifacts.refresh()
    expect(page.phase.kind).toBe('gone')
  })

  it('offline, shows what it last read and refuses changes', async () => {
    const { page, said, link } = await open()
    page.receive(ask(1, 'read'))
    await settle()
    link(false)
    expect(page.keptFrom).not.toBeNull()
    for (const message of [ask(2, 'read'), ask(3, 'another'), ask(4, 'change', true)]) page.receive(message)
    await settle()
    expect(said.slice(1).map((message) => ('answers' in message ? 'answers' : 'error' in message && message.isOffline))).toEqual(['answers', true, true])
    page.receive({ type: 'failed', message: 'Couldn’t load https://esm.sh/chart', line: 0, isBlank: true })
    expect(page.isBroken).toBe(false)
    link(true)
    await settle()
    expect([page.keptFrom, said.at(-1)?.type]).toEqual([null, 'changed'])
  })

  it('says a change that got no answer may be saved, and has the page look again', async () => {
    const { fake, page, said } = await open()
    fake.answer = () => Promise.reject(new GatewayHTTPFailure(502, 'Unreachable (HTTP 502)', null))
    page.receive(ask(1, 'change', true))
    await settle()
    expect(said).toEqual([{ type: 'answer', id: 1, error: expect.stringContaining('may or may not be saved'), isOffline: true }, { type: 'changed' }])
    // The gateway started again meanwhile and can't tell: its words, and not the page's fault.
    fake.answer = () => Promise.reject(new GatewayHTTPFailure(409, 'x (HTTP 409)', { detail: 'Hermes restarted just then.' }))
    page.receive(ask(2, 'change', true))
    await settle()
    expect(said.slice(2)).toEqual([{ type: 'answer', id: 2, error: 'Hermes restarted just then.', isOffline: true }, { type: 'changed' }])
    fake.answer = () => Promise.reject(new GatewayHTTPFailure(400, 'x (HTTP 400)', { detail: 'no such table: crads' }))
    page.receive(ask(3, 'change', true))
    await settle()
    expect(said.slice(4)).toEqual([{ type: 'answer', id: 3, error: 'no such table: crads' }])
  })

  it('sends what you press to its chat as the page’s words, under the name it has then', async () => {
    const { artifacts, fake } = bot()
    const sent: Array<ReturnType<typeof readPagePrompt>> = []
    let now = 0
    const page = new ArtifactPage(artifacts, 'launch-board', {
      send: async (prompt) => {
        sent.push(readPagePrompt(prompt))
        return widgetSent
      },
      open: () => {},
      now: () => now
    })
    page.start()
    await settle()
    const said: ArtifactPageMessage[] = []
    page.begin((message) => said.push(message))
    const press = async (id: number) => {
      now += 5_000
      page.receive({ type: 'tap' })
      page.receive({ type: 'send', id, body: 'What next?' })
      await settle()
    }
    await press(1)
    fake.artifacts = [board({ name: 'Launch plan' })]
    await artifacts.refresh()
    await press(2)
    expect(sent).toEqual(['Launch board', 'Launch plan'].map((name) => ({ name, text: 'What next?' })))
    expect(said).toEqual([1, 2].map((id) => expect.objectContaining({ id, ack: widgetSent })))
  })

  it('that needs a newer app says so instead of running, until its Bot writes it for this one', async () => {
    const from = bot()
    from.fake.artifacts = [board({ needs: artifactVersion + 1 })]
    const { page, artifacts, fake } = await open(from)
    expect(page.phase).toEqual({ kind: 'newer', revision: 1 })
    fake.artifacts = [board({ page_revision: 2, needs: artifactVersion })]
    await artifacts.refresh()
    await settle()
    expect(page.phase.kind).toBe('running')
  })

  it('opens from this device’s copy while offline, and says so without one', async () => {
    const first = await open()
    first.page.receive(ask(1, 'read'))
    await settle()
    first.stop()
    const later = bot(new Fake(), first.kept)
    later.link(false)
    const { page, said } = await open(later)
    expect([page.phase, page.artifact?.name, page.keptFrom !== null]).toEqual([{ kind: 'running', html: '<p>One</p>', revision: 1 }, 'Launch board', true])
    page.receive(ask(1, 'read'))
    await settle()
    expect(said).toEqual([{ type: 'answer', id: 1, answers: [{ columns: ['n'], rows: [[1]] }] }])
    const nowhere = bot()
    nowhere.link(false)
    expect((await open(nowhere)).page.phase.kind).toBe('offline')
  })

  it('says it’s broken only with nothing to see, and starts over on Try Again', async () => {
    const { page, artifacts } = await open()
    page.receive({ type: 'failed', message: 'x is not defined', line: 3, isBlank: true })
    expect([page.isBroken, artifacts.brokenBy('launch-board') !== null]).toEqual([true, true])
    const before = page.frameKey
    page.retry()
    expect([page.isBroken, artifacts.brokenBy('launch-board') !== null, page.frameKey === before]).toEqual([false, false, false])
    page.receive({ type: 'failed', message: 'x is not defined', line: 3, isBlank: false })
    expect([page.isBroken, page.failure?.line]).toEqual([false, 3])
  })

  it('isn’t broken after all once it draws something', async () => {
    const { page, artifacts } = await open()
    page.receive({ type: 'failed', message: 'x is not defined', line: 3, isBlank: true })
    page.receive({ type: 'drawn' })
    expect([page.isBroken, artifacts.brokenBy('launch-board'), page.failure?.isBlank]).toEqual([false, null, false])
  })

  it('stays asked about until its Bot writes the page again', async () => {
    const { page, artifacts, fake } = await open()
    page.receive({ type: 'failed', message: 'x is not defined', line: 3, isBlank: true })
    artifacts.askedToFix('launch-board')
    expect(artifacts.isAskedToFix('launch-board')).toBe(true)
    fake.artifacts = [board({ page_revision: 2 })]
    await artifacts.refresh()
    expect([artifacts.isAskedToFix('launch-board'), artifacts.brokenBy('launch-board')]).toEqual([false, null])
  })

  it('keeps a copy of a page that asks for nothing', async () => {
    const first = await open()
    first.page.receive({ type: 'loaded' })
    first.stop()
    const later = bot(new Fake(), first.kept)
    later.link(false)
    const { page } = await open(later)
    expect([page.phase.kind, page.keptFrom !== null && Date.now() - page.keptFrom < 5_000]).toEqual(['running', true])
  })

  it('runs again once a site is allowed', async () => {
    const from = bot()
    from.fake.artifacts = [board({ sites: [{ host: 'api.weather.example', why: 'the forecast', state: 'asked' }] })]
    const { page, fake, artifacts } = await open(from)
    expect([page.siteAsked?.host, page.sites]).toEqual(['api.weather.example', []])
    const before = page.frameKey
    fake.artifacts = [board({ sites: [{ host: 'api.weather.example', why: 'the forecast', state: 'allowed' }] })]
    await artifacts.refresh()
    expect([page.siteAsked, page.sites, page.frameKey === before]).toEqual([null, ['api.weather.example'], false])
  })
})

it('keeps the newest answers that fit', () => {
  const answers = new LastAnswers()
  for (let index = 0; index < 100; index++) answers.keep([[`SELECT ${index}`, null]], [index])
  expect([answers.all.length, answers.to([['SELECT 99', null]]), new LastAnswers(answers.all).to([['SELECT 1', null]])]).toEqual([60, [99], null])
  answers.keep([['big', null]], ['x'.repeat(3_000_000)])
  expect(answers.all).toEqual([])
  vi.restoreAllMocks()
})
