/** What steps back in a long reply, marked in its Markdown. The marks were also read by the view's own parser (January 2027), which no test here can run. */
import '../src/phone/globals'
import { replyOutline } from '@/model/chat/shades/replyOutline'
import { fadedInk, shadeWords } from '../src/chat/shade'
import { darkTheme, lightTheme } from '../src/theme'

/** `levels`: a letter a sentence, `k` for what matters. */
function shaded(markdown: string, levels: string, texts = [markdown]) {
  const sentences = replyOutline([markdown]).sentences.map(({ text }) => text)
  expect(sentences).toHaveLength(levels.length)
  return shadeWords(texts, { sentences, levels: [...levels].map((level) => (level === 'k' ? 'key' : level === 'q' ? 'quiet' : 'plain')) })
}
const marked = (markdown: string, levels: string) => shaded(markdown, levels)?.map(({ text }) => text).join('\n') ?? null

describe('a reply’s shades', () => {
  it('mark what doesn’t matter, in one grey, with the marks that touch it', () => {
    expect(marked('Merge it? It “works.” It took an hour.', 'kpq')).toBe('Merge it? ==It “works.” It took an hour.==')
    expect(marked('## Done\n\n- One here.\n- Two here.\n\n> Three here.', 'kpkp')).toBe('## Done\n\n- ==One here.==\n- Two here.\n\n> ==Three here.==')
  })

  it('take bold words, links and code whole', () => {
    expect(marked('It has **free space** left. Shall I?', 'pk')).toBe('==It has **free space** left.== Shall I?')
    expect(marked('See [the docs](https://a.example/x) and `df`. Shall I?', 'pk')).toBe('==See [the docs](https://a.example/x) and `df`.== Shall I?')
    expect(marked('**One here. Two here.** Three here.', 'kpk')).toBe('**One here. ==Two here.==** Three here.')
  })

  it('say which links step back, for their own colour', () => {
    const [only] = shaded('See https://a.example/x first. Then https://b.example/y now.', 'pk')!
    expect([...only!.links]).toEqual(['https://a.example/x'])
  })

  it('keep a reply’s own equals signs', () => {
    expect(marked('Here a==b and c==dd. Then `x==1`. Shall I?', 'pkk')).toBe('==Here a\\=\\=b and c\\=\\=dd.== Then `x==1`. Shall I?')
  })

  it('reach over a table and code, which stay as they are', () => {
    const markdown = 'First one.\n\n```\nFirst one.\n```\n\nLast one.'
    expect(marked(markdown, 'kp')).toBe('First one.\n\n```\nFirst one.\n```\n\n==Last one.==')
    expect(shaded('Before it.\n\n| a |\n| - |\n| b |\n\nAfter it.', 'pp', ['Before it.', 'After it.'])?.map(({ text }) => text)).toEqual(['==Before it.==', '==After it.=='])
  })

  it('are none at all when a sentence can’t be found or marked', () => {
    expect(shaded('One here. Two here.', 'pk', ['One here.'])).toBeNull()
    expect(marked('It is $a + b$ now. Shall I?', 'pk')).toBeNull()
    expect(marked('Some words.\n\n    set in far', 'pp')).toBeNull()
    expect(marked('See un**one here. Two** here.', 'kp')).toBe('See un**one here. ==Two==** ==here.==')
    expect(marked('See it**one here. Two** here.', 'pk')).toBeNull()
  })

  it('are of the ink, on light and dark, and darker with Increase Contrast', () => {
    expect(fadedInk(lightTheme, 'medium', false)).toBe('rgba(17, 17, 17, 0.59)')
    expect(fadedInk(darkTheme, 'strong', false)).toBe('rgba(240, 240, 240, 0.46)')
    expect(fadedInk(darkTheme, 'strong', true)).toBe('rgba(240, 240, 240, 0.72)')
  })
})
