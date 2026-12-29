/** Quotes from a reply or a selection, as they wait in the draft and go in the message (src/features/composer/quotes.ts). */
import { describe, expect, it } from 'vitest'
import { addingQuote, hasReplies, messageParts, quoted, quotedMessage, quoteOfMessage, quoteOfSelection, splitQuotes } from '@/features/composer/quotes'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

describe('quoteOfMessage', () => {
  it('keeps a message’s plain words, without its files, markers or Markdown', () => {
    const quote = quoteOfMessage('Forge', 'Here’s the **plan**, see [the doc](https://hermes.example.com/doc).\n\nMEDIA:/tmp/chart.png\n[[as_document]]')
    expect(quote).toEqual({ author: 'Forge', excerpt: 'Here’s the plan, see the doc.', mention: null, lines: ['Here’s the plan, see the doc.'], note: '' })
  })

  it('shortens a long message to 200 characters', () => {
    expect([...quoteOfMessage('Scout', 'a'.repeat(300)).excerpt]).toHaveLength(201)
  })

  it('leaves tables out, and quotes one on its own by its columns', () => {
    const table = '| Bot | Model |\n|:---|---:|\n| Forge | Large |\n| Scout | Small |'
    expect(quoteOfMessage('Forge', `There are two setups:\n\n${table}\n\nBoth work.`).excerpt).toBe('There are two setups: Both work.')
    expect(quoteOfMessage('Forge', table).excerpt).toBe('Bot, Model')
    expect(quoteOfMessage('Forge', 'Run `a | b`, then ---').excerpt).toBe('Run a | b, then ---')
  })
})

describe('quoted', () => {
  const from = (content: TranscriptItem['content']) => quoted({ id: 1, content, date: null, reactions: [] } as unknown as TranscriptItem, 'Forge')

  it('says whose words a message is, and is nothing for the rest', () => {
    expect(from({ kind: 'assistant', text: 'Done' })).toEqual({ author: 'Forge', text: 'Done' })
    expect(from({ kind: 'routine', name: 'Morning', output: 'All well' })).toEqual({ author: 'From the routine “Morning”', text: 'All well' })
    expect(from({ kind: 'background', task: 'Tests', result: 'Passed' })).toEqual({ author: 'Forge', text: 'Passed' })
    expect(from({ kind: 'notice', text: 'Stopped' })).toBeNull()
  })

  it('takes your answer, not the message it answered', () => {
    expect(from({ kind: 'user', text: '> Forge: Disk is 91% full\n\nHow much can go?' })?.text).toBe('How much can go?')
    expect(from({ kind: 'user', text: '> Forge: Disk is 91% full' })?.text).toBe('> Forge: Disk is 91% full')
  })
})

describe('quoteOfSelection', () => {
  it('keeps the words picked, line by line', () => {
    expect(quoteOfSelection('Scout', '  first line\n\nsecond line \n', 'scout', ' Why? ')).toEqual({
      author: 'Scout',
      excerpt: 'first line second line',
      mention: 'scout',
      lines: ['first line', 'second line'],
      note: 'Why?'
    })
  })
})

describe('the message', () => {
  it('puts each quote and its answer before your words', () => {
    const quotes = [quoteOfSelection('Forge', 'Disk is 91% full', null, 'How much can go?'), quoteOfMessage('You', 'Check db-1')]
    expect(quotedMessage(quotes, 'Thanks')).toBe('> Forge: Disk is 91% full\n\nHow much can go?\n\n> You: Check db-1\n\nThanks')
    expect(quotedMessage([], 'Thanks')).toBe('Thanks')
  })

  it('addresses each quoted room member once, so only they answer', () => {
    const quotes = [quoteOfMessage('Forge', 'One', 'forge'), quoteOfMessage('Forge', 'Two', 'forge'), quoteOfMessage('Scout', 'Three', 'scout')]
    expect(quotedMessage(quotes, '')).toBe('> Forge: One\n\n> Forge: Two\n\n> Scout: Three\n\n@forge @scout')
  })

  it('counts a quote you answered as something to send', () => {
    expect(hasReplies([quoteOfMessage('Forge', 'One')])).toBe(false)
    expect(hasReplies([quoteOfSelection('Forge', 'One', null, 'Yes')])).toBe(true)
  })

  it('keeps one quote of the same words, with your newest answer', () => {
    const first = quoteOfSelection('Forge', 'One', null, 'First')
    expect(addingQuote([first], quoteOfSelection('Forge', 'One'))).toEqual([first])
    expect(addingQuote([first], quoteOfSelection('Forge', 'One', null, 'Second'))[0].note).toBe('Second')
    expect(addingQuote([first], quoteOfSelection('Scout', 'One'))).toHaveLength(2)
  })
})

describe('reading a sent message back', () => {
  it('splits it into its quotes and your words', () => {
    const sent = '> Forge: Disk is 91% full\n> and growing\n\nHow much can go?\n\n> You: Check db-1\n\nThanks'
    expect(messageParts(sent)).toEqual([
      { kind: 'quote', text: 'Forge: Disk is 91% full and growing' },
      { kind: 'text', text: 'How much can go?' },
      { kind: 'quote', text: 'You: Check db-1' },
      { kind: 'text', text: 'Thanks' }
    ])
    expect(splitQuotes(sent)).toEqual({ quotes: ['Forge: Disk is 91% full and growing', 'You: Check db-1'], text: 'How much can go?\n\nThanks' })
  })

  it('leaves your own Markdown quote in the middle as your words', () => {
    expect(splitQuotes('Look:\n\n> a quote of mine')).toEqual({ quotes: [], text: 'Look:\n\n> a quote of mine' })
  })
})
