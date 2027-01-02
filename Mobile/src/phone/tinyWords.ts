/** What TinyASR has heard so far, from its events: words that are final, and those it may still change. */
interface Word {
  text: string
  /** Written without a space before it, as in Chinese. */
  join?: boolean
}
type Event = { type: 'commit' | 'replace'; words: Word[] } | { type: 'partial'; open: Word[]; tail: Word[] } | { type: 'eou' }

const written = (words: Word[]) => words.reduce((text, { text: word, join }) => (text === '' || join ? text + word : `${text} ${word}`), '')

export class TinyWords {
  private kept: Word[] = []
  private open: Word[] = []

  take(events: string) {
    for (const event of JSON.parse(events) as Event[]) {
      if (event.type === 'commit') this.kept.push(...event.words)
      else if (event.type === 'replace') this.kept = event.words
      if (event.type === 'partial') this.open = [...event.open, ...event.tail]
      else if (event.type !== 'eou') this.open = []
    }
  }

  /** It ends a sentence you haven't finished with "...", which nobody said. */
  get text(): string {
    return written([...this.kept, ...this.open]).replace(/\s*(\.\.\.|…)$/, '')
  }
}
