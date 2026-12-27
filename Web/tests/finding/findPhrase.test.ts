/** Ports of HermesKit's ChatFindTests for the phrase, and what a message draws for Find to count in. */
import { describe, expect, it } from 'vitest'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { ChatFindIndex } from '@/model/search/chatFind'
import { drawnInline, drawnReply, drawnTexts } from '@/model/search/drawnTexts'
import { phraseRanges } from '@/model/search/findPhrase'

const items = (contents: Content[]): TranscriptItem[] => contents.map((content, id) => ({ id, content, rowId: null, reactions: [], date: null }))
const you = (text: string): Content => ({ kind: 'user', text })
const bot = (text: string): Content => ({ kind: 'assistant', text })
const marked = (query: string, text: string) => phraseRanges(query, text).map((range) => text.slice(range.start, range.end))

describe('Find’s phrase', () => {
  it('is found as typed, not its words anywhere', () => {
    const apart = 'Pack it into the van, and the leftovers go back in the automated box on the shelf.'
    const together = 'Then we put the box on the shelf by the door.'
    const index = new ChatFindIndex()
    const chat = items([bot(apart), bot(together)])
    expect(index.matches('in the van box', chat)).toEqual([])
    expect(index.matches('put the box on', chat)).toEqual([1])
    expect(phraseRanges('put the box on', together)).toEqual([{ start: 8, end: 22 }])
  })

  it('ignores case, accents and the spaces around it', () => {
    expect(marked('  café near ', 'Book the CAFÉ Near the office')).toEqual(['CAFÉ Near'])
    expect(marked('ÉCOLE', 'école Ecole e\u0301cole')).toEqual(['école', 'Ecole', 'e\u0301cole'])
    expect(marked('كتاب جديد', 'هذا كِتَابٌ جَدِيدٌ')).toEqual(['كِتَابٌ جَدِيدٌ'])
  })

  it('counts only where it can be marked', () => {
    // "ß" and "ﬁ" fold to two letters: half of either is no place.
    expect(marked('ss', 'Straße')).toEqual([])
    expect(marked('il', 'die ﬁle')).toEqual([])
    expect(marked('ﬁle', 'die ﬁle')).toEqual(['ﬁle'])
    const index = new ChatFindIndex()
    expect(index.matches('il', items([bot('die ﬁle')]))).toEqual([])
  })

  it('keeps a skin tone part of its emoji', () => {
    expect(marked('👍 yes', '👍🏽 yes, 👍 yes')).toEqual(['👍 yes'])
    expect(marked('👍🏽 yes', '👍🏽 yes, 👍 yes')).toEqual(['👍🏽 yes'])
    expect(marked('ok 👍', 'ok 👍🏽')).toEqual([])
  })

  it('runs over a line break and any white space, not a blank line', () => {
    expect(marked('the beta', 'We ship the\nbeta build')).toEqual(['the\nbeta'])
    expect(marked('ship  the\nbeta', 'ship the beta')).toEqual(['ship the beta'])
    expect(marked('here the', 'ends here\n\nthe second')).toEqual([])
    expect(marked('here the', 'ends here\u2029the second')).toEqual([])
  })

  it('marks each place in order, inside words too', () => {
    expect(marked('deploy staging', 'Deploy staging, then deploy to staging, then DEPLOY  staging')).toEqual(['Deploy staging', 'DEPLOY  staging'])
    expect(marked('ployment fin', 'The deployment finished.')).toEqual(['ployment fin'])
    expect(marked('aa', 'aaaa')).toEqual(['aa', 'aa'])
    expect(marked('a', 'a cat')).toEqual([])
  })

  it('reads a message once, and again when it changes', () => {
    const index = new ChatFindIndex()
    const first = items([you('ship the beta')])
    expect(index.matches('beta', first)).toEqual([0])
    expect(index.lastRead).toBe(1)
    const more = [...first, { ...items([bot('The beta shipped.')])[0], id: 1 }]
    expect(index.matches('the beta', more)).toEqual([1, 0])
    expect(index.lastRead).toBe(1)
    index.matches('beta', [first[0], { ...more[1], content: bot('Nothing') }])
    expect(index.lastRead).toBe(1)
  })
})

describe('what a message draws', () => {
  it('reads a phrase across bold and a link’s words, not a link’s address', () => {
    expect(drawnInline('Ship **the** [beta build](https://x.example.com/a) `now` and _then_ snake_case_name')).toBe('Ship the beta build now and then snake_case_name')
    expect(drawnInline('2 \\* 3 and https://example.com/a_b_c')).toBe('2 * 3 and https://example.com/a_b_c')
  })

  it('splits a reply into its blocks', () => {
    const reply = ['# Plan', 'One line', 'and the next', '', '- first', '- [x] second', '', '| Name | Cost |', '| --- | --: |', '| Bold **one** | 4 |', '', '```ts', 'const a = 1', '```', '```mermaid', 'graph TD', '```', '> a quote', 'MEDIA:/tmp/a.png'].join('\n')
    expect(drawnReply(reply)).toEqual(['Plan', 'One line\nand the next', 'first', 'second', 'Name', 'Cost', 'Bold one', '4', 'const a = 1', 'a quote'])
  })

  it('leaves out what you quoted, and what Find skips', () => {
    const [mine, notice] = items([you('> Atlas: Postgres is enough\n\nThanks'), { kind: 'notice', text: 'Stopped' } as Content])
    expect(drawnTexts(mine)).toEqual(['Thanks'])
    expect(drawnTexts(notice)).toEqual([])
  })
})
