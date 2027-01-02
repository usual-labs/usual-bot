// Which sentences of a long reply matter: how it's cut up, the levels its scores give, and who's asked when.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScoringAnswers, ScoringRequest, ScoringService } from '@shared/scoring'
import { makeDemoGateway } from '@/demo'
import { ApiFailure } from '@/gateway/apiFailure'
import { fewerLevels, type Level, levelsFrom, scoringRequest } from '@/model/chat/shades/replyLevels'
import { replyOutline, segmentsByMarks } from '@/model/chat/shades/replyOutline'
import { longReply, type LongReply, ReplyShades } from '@/model/chat/shades/ReplyShades'
import { Labs } from '@/model/settings/labs'

const texts = (markdown: string) => replyOutline([markdown]).sentences.map((sentence) => sentence.text)

describe('a reply’s outline', () => {
  it('reads sentences without their Markdown, and leaves out code, tables and pictures', () => {
    const markdown = ['## The plan', '**Turbopuffer** fits, e.g. for [docs search](https://example.com). it’s `fast` too.', '```sh', 'Not this. Nor this.', '```', '| a | b |', '![A chart](/tmp/chart.png)', '> Quoted words.', '- [x] Done.'].join('\n')
    expect(texts(markdown)).toEqual(['The plan', 'Turbopuffer fits, e.g. for docs search.', 'it’s fast too.', 'Quoted words.', 'Done.'])
  })

  it('knows what a title leads into', () => {
    const { blocks } = replyOutline(['Left on your side:\n- Pick a bio.\n  - A or B.\n- Reply to Sam.\n\nAll else is done.'])
    expect(blocks.map((block) => [block.kind, block.isTitle, block.isDeep, block.under, block.title])).toEqual([
      ['words', true, false, [1, 2, 3], null],
      ['item', false, false, [], 0],
      ['item', false, true, [], 0],
      ['item', false, false, [], 0],
      ['words', false, false, [], null]
    ])
  })

  it('counts the sentences in each piece a file splits it into', () => {
    expect(replyOutline(['One here. Two here.', 'Three here.']).counts).toEqual([2, 1])
  })

  it('is cut up the same without `Intl.Segmenter`, which iPhone’s engine lacks', () => {
    const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
    const gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    const said = gateway.contacts.flatMap(({ id }) => gateway.thread(id).state.items.flatMap(({ content }) => (content.kind === 'assistant' ? content.text.split('\n').filter((line) => line.trim() !== '') : [])))
    expect(said.length).toBeGreaterThan(50)
    const odd = ['你好。再见！好吗？', 'It said “no.” Then, e.g. this. OK', 'Version 1.2.3 is in README.md. Look!', 'Really?! Yes... maybe. No. 5 is next.', 'In the U.S. today? Yes! - or not. 3 left.', 'Is it (really?), yes. (So it is.) Done', 'No end']
    for (const line of [...said, ...odd]) expect(segmentsByMarks(line)).toEqual([...segmenter.segment(line)].map(({ segment }) => segment))
  })
})

/** Answers that give each sentence `key`, `quiet` or neither, by a letter each. */
function answers(letters: string): ScoringAnswers {
  const probabilities = Object.fromEntries([...letters].map((letter, index) => [`s${index}`, letter === 'k' ? 0.5 : 0]))
  const each = [...letters].flatMap((letter, index) => [
    [`summary_${index}`, { noul: letter === 'k' ? 0.9 : letter === 'q' ? 0 : 0.4 }],
    [`ask_${index}`, { noul: letter === 'k' ? 0.5 : 0 }],
    [`skip_${index}`, { noul: letter === 'q' ? 0.9 : letter === 'k' ? 0 : 0.2 }]
  ])
  return { one: { probabilities }, needs: { probabilities }, ...Object.fromEntries(each) }
}
const levels = (markdown: string, letters: string) => levelsFrom(replyOutline([markdown]), answers(letters))?.map((level: Level) => level[0]).join('')

describe('levels', () => {
  const list = 'The work is finished now.\n\nLeft on your side:\n- Pick a bio.\n- Reply to Sam.\n- Merge the fix.\n\nI checked every page. They all load.'

  it('marks a short list’s items alike once half stand out, and its title with them', () => {
    // The title and the third item scored low by themselves.
    expect(levels(list, 'ppkkqqq')).toBe('pkkkkqq')
  })

  it('steps a paragraph back whole or not at all, and never beside a line that stands out', () => {
    const paragraphs = 'It works.\n\nFirst thing. Second thing. Third thing.\n\nMerge it? It takes a minute. No rush.'
    expect(levels(paragraphs, 'pqppkqq')).toBe('ppppkpp')
    expect(levels(paragraphs, 'pqqpkqq')).toBe('pqqqkpp')
  })

  it('has a level for a paragraph or a list whose best line nearly stood out, and its title', () => {
    const near = 'It works. Merge it?\n\nWhat changed:\n- The page is faster.\n- The form is fixed.\n- The menu moved.\n\nI used the old colours. They fit.'
    // The model would put the first item in a summary, and nothing else in the list.
    const given = { ...answers('kkppppppp'), summary_3: { noul: 0.95 }, skip_3: { noul: 0 } }
    const all = levelsFrom(replyOutline([near]), given)!
    expect(all.map((level) => level[0]).join('')).toBe('kkuuuupp')
    expect(all.map((level) => fewerLevels(level, 3)[0]).join('')).toBe('kkpppppp')
  })

  it('shows as many as the person wants, what matters always apart', () => {
    const all: Level[] = ['key', 'useful', 'plain', 'quiet']
    const shown = (count: 2 | 3 | 4) => all.map((level) => fewerLevels(level, count)[0]).join('')
    expect([shown(4), shown(3), shown(2)]).toEqual(['kupq', 'kppq', 'kppp'])
  })

  it('leaves a reply alone when nothing in it stands out', () => {
    expect(levels(list, 'pqqqqqq')).toBe('ppppppp')
  })

  it('is nothing when the model left a sentence out', () => {
    const { ask_3: _left, ...rest } = answers('ppkkqqq')
    expect(levelsFrom(replyOutline([list]), rest)).toBeNull()
  })

  it('asks which sentence to read with every sentence but the titles as the options', () => {
    const { state, questions } = scoringRequest(replyOutline([list]), list, 'How is it going?')
    expect(state).toEqual({ person_asked: 'How is it going?', assistant_replied: list })
    expect(questions.one).toMatchObject({ type: 'choice', criteria: { s0: 'The work is finished now.', s2: 'Pick a bio.' } })
    expect(Object.keys((questions.one as { criteria: object }).criteria)).not.toContain('s1')
    expect(questions.skip_2.instructions).toContain('It is under the title: "Left on your side:"')
  })
})

describe('asking', () => {
  const said = (name: string) => `${name} is ready to look at. It took four tries this morning. The tests pass on every machine. Nothing else changed in the app. The old version is still there. Should I merge it today?`
  const reply = (name: string): LongReply => longReply(said(name), [said(name)])!
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  let settings: Labs
  let asked: Array<{ service: ScoringService; request: ScoringRequest; answer: (what: ScoringAnswers | Error) => void }>
  const ask = (service: ScoringService, request: ScoringRequest) =>
    new Promise<{ answers: ScoringAnswers }>((resolve, reject) => asked.push({ service, request, answer: (what) => (what instanceof Error ? reject(what) : resolve({ answers: what })) }))
  const namesAsked = () => asked.map(({ request }) => request.state.assistant_replied.split(' ')[0])
  beforeEach(() => {
    // The brain's tests have no page: a storage of its own.
    const kept = new Map<string, string>()
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } })
    settings = new Labs()
    asked = []
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('takes only long replies', () => {
    expect(longReply('Done. It works.', ['Done. It works.'])).toBeNull()
    const endless = 'One more thing happened. '.repeat(101)
    expect(longReply(endless, [endless])).toBeNull()
    expect(reply('Alpha').outline.sentences).toHaveLength(6)
  })

  it('asks nothing while it’s off, then the newest first and three at once', async () => {
    const shades = new ReplyShades(settings, ask)
    for (const name of ['A', 'B', 'C', 'D', 'E']) shades.want(reply(name), () => 'Hi')
    await settle()
    expect(asked).toHaveLength(0)
    settings.setShades(true)
    expect(namesAsked()).toEqual(['E', 'D', 'C'])
    asked[0].answer(answers('kqqqqk'))
    await settle()
    expect(namesAsked()).toEqual(['E', 'D', 'C', 'B'])
    expect(shades.levelsOf(reply('E'))).toBe('kppppk')
  })

  it('keeps levels, without the reply’s words, and doesn’t ask again', async () => {
    settings.setShades(true)
    const shades = new ReplyShades(settings, ask)
    shades.want(reply('Kept'), () => 'Hi')
    await settle()
    asked[0].answer(answers('kqqqqk'))
    await settle()
    expect(new ReplyShades(settings, ask).levelsOf(reply('Kept'))).toBe('kppppk')
    expect(window.localStorage.getItem('usualbot.labs.shades.kept')).not.toMatch(/ready|merge/)
    shades.want(reply('Kept'), () => 'Hi')
    await settle()
    expect(asked).toHaveLength(1)
  })

  it('leaves out a reply that’s off the screen before its turn', async () => {
    settings.setShades(true)
    const shades = new ReplyShades(settings, ask)
    const gone = shades.want(reply('Gone'), () => 'Hi')
    gone()
    await settle()
    expect(asked).toHaveLength(0)
  })

  const down = new ApiFailure(502, 'down', 'Vercel AI Gateway has a problem right now.')
  const wait = (time: number) => vi.advanceTimersByTimeAsync(time)
  /** Asks about `names`, on a clock of the test's own. */
  const started = async (...names: string[]) => {
    vi.useFakeTimers()
    settings.setShades(true)
    const shades = new ReplyShades(settings, ask)
    const gone = names.map((name) => shades.want(reply(name), () => 'Hi'))
    await wait(0)
    return { shades, gone }
  }

  it('tries again when the service has a problem: soon, then less often', async () => {
    const { shades } = await started('A')
    for (const [turn, pause] of [2_000, 10_000, 60_000].entries()) {
      asked[turn].answer(down)
      await wait(pause - 100)
      expect(asked).toHaveLength(turn + 1)
      expect(shades.problem).toBe('Vercel AI Gateway has a problem right now. Usual Bot will try again soon.')
      await wait(200)
      expect(asked).toHaveLength(turn + 2)
    }
    asked[3].answer(answers('kqqqqk'))
    await wait(0)
    expect(shades.levelsOf(reply('A'))).toBe('kppppk')
    expect(shades.problem).toBeNull()
  })

  it('tries again for as long as it’s offline, and asks about all that waited once it isn’t', async () => {
    const { shades } = await started('A', 'B')
    const offline = new ApiFailure(502, 'unreachable', 'Couldn’t reach it.')
    for (let turn = 0; turn < 10; turn++) {
      for (const { answer } of asked) answer(offline)
      await wait(60_000)
    }
    asked.at(-1)!.answer(answers('kqqqqk'))
    asked.at(-2)!.answer(answers('kqqqqk'))
    await wait(0)
    expect(['A', 'B'].map((name) => shades.levelsOf(reply(name)))).toEqual(['kppppk', 'kppppk'])
  })

  it('leaves a reply that never works, and goes on with the others', async () => {
    const { shades, gone } = await started('Bad')
    for (let turn = 0; turn < 8; turn++) {
      asked.at(-1)!.answer(down)
      await wait(60_000)
    }
    expect(asked).toHaveLength(5)
    shades.want(reply('Good'), () => 'Hi')
    await wait(0)
    expect(namesAsked().at(-1)).toBe('Good')
    // Opened again, it still isn't asked about; with a key that works again it is.
    gone[0]()
    shades.want(reply('Bad'), () => 'Hi')
    await wait(0)
    expect(asked).toHaveLength(6)
    shades.retry()
    expect(namesAsked().at(-1)).toBe('Bad')
  })

  it('doesn’t try again what the service won’t take', async () => {
    const { shades } = await started('A')
    asked[0].answer(new ApiFailure(502, 'failed', 'Couldn’t score this.'))
    await wait(120_000)
    expect(asked).toHaveLength(1)
    expect(shades.problem).toBe('Couldn’t score this.')
  })

  it('waits longer for credit, and goes on at once when a key works again', async () => {
    const { shades } = await started('A')
    const broke = new ApiFailure(402, 'no_credit', 'Your account is out of credit.')
    asked[0].answer(broke)
    await wait(599_000)
    expect(asked).toHaveLength(1)
    expect(shades.problem).toBe('Your account is out of credit.')
    await wait(2_000)
    expect(asked).toHaveLength(2)
    asked[1].answer(broke)
    await wait(0)
    shades.retry()
    expect(shades.problem).toBeNull()
    expect(asked).toHaveLength(3)
  })

  it('takes no notice of the old key once there’s a new one', async () => {
    const { shades } = await started('A')
    shades.retry()
    asked[0].answer(new ApiFailure(401, 'key_refused', 'Refused.'))
    await wait(0)
    expect(shades.problem).toBeNull()
    expect(asked).toHaveLength(2)
  })

  it('asks the other service once it’s chosen', async () => {
    const { shades } = await started('A')
    asked[0].answer(new ApiFailure(401, 'key_refused', 'Vercel AI Gateway refused this key.'))
    await wait(0)
    expect(shades.problem).toBe('Vercel AI Gateway refused this key.')
    settings.setShadesService('openrouter')
    expect(shades.problem).toBeNull()
    expect(asked.map(({ service }) => service)).toEqual(['vercel', 'openrouter'])
  })

  it('doesn’t try again for a reply that’s off the screen', async () => {
    const { gone } = await started('A')
    asked[0].answer(down)
    await wait(0)
    gone[0]()
    await wait(60_000)
    expect(asked).toHaveLength(1)
  })
})
