// @vitest-environment jsdom
/** Port of HermesKitTests/DraftsTests.swift: drafts kept in this browser, per gateway. */
import { beforeEach, describe, expect, it } from 'vitest'
import { Drafts, draftsKey } from '@/model/drafts'

const quote = { author: 'Atlas', excerpt: 'Turbopuffer fits best', lines: ['Turbopuffer fits best'], note: '' }

beforeEach(() => {
  window.localStorage.clear()
})

describe('drafts', () => {
  it('keeps each chat’s own draft across visits', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Compare it with pgvector')
    drafts.setText('forge', 'Ship it')
    drafts.save()
    const again = new Drafts('gw')
    expect(again.text('atlas')).toBe('Compare it with pgvector')
    expect(again.text('forge')).toBe('Ship it')
    expect(new Drafts('other').text('atlas')).toBe('')
  })

  it('keeps the replies waiting above the box with the draft', () => {
    const drafts = new Drafts('gw')
    drafts.setQuotes('atlas', [quote])
    drafts.save()
    expect(new Drafts('gw').quotes('atlas')).toEqual([quote])
  })

  it('drops a draft once it’s sent or cleared, and spaces aren’t one', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Hello')
    drafts.save()
    drafts.setText('atlas', '   ')
    drafts.save()
    expect(window.localStorage.getItem(`usualbot.${draftsKey('gw')}`)).toBeNull()
  })

  it('deletes them on signing out', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Hello')
    drafts.save()
    drafts.clear()
    expect(drafts.text('atlas')).toBe('')
    expect(new Drafts('gw').text('atlas')).toBe('')
  })

  it('follows a renamed Bot and goes with a deleted one', () => {
    const drafts = new Drafts('gw')
    drafts.setText('scout', 'Look into it')
    drafts.move('scout', 'finder')
    expect(drafts.text('finder')).toBe('Look into it')
    expect(drafts.text('scout')).toBe('')
    drafts.forget('finder')
    expect(drafts.text('finder')).toBe('')
  })

  it('leaves the other chats’ message boxes alone as you type', () => {
    const drafts = new Drafts('gw')
    let redrawn = 0
    drafts.entry('forge').subscribe(() => redrawn++)
    drafts.setText('atlas', 'a')
    drafts.setText('atlas', 'ab')
    expect(redrawn).toBe(0)
  })

  it('keeps the demo’s only while the page is open', () => {
    const drafts = new Drafts(null)
    drafts.setText('atlas', 'Hello')
    drafts.save()
    expect(window.localStorage.length).toBe(0)
  })
})

describe('a chat open in two windows', () => {
  /** What the browser tells every other window after a write. */
  const told = () => window.dispatchEvent(new StorageEvent('storage', { key: `usualbot.${draftsKey('gw')}` }))
  const waiting = { id: 'a', text: 'Hello', isHeld: false, outbox: 'waiting' as const }

  it('keeps what each window wrote, and what waits to send', () => {
    const main = new Drafts('gw')
    const own = new Drafts('gw')
    main.setText('atlas', 'Compare it with pgvector')
    main.setOutbox('scout', [waiting])
    main.save()
    own.setText('forge', 'Ship it')
    own.save()
    const again = new Drafts('gw')
    expect([again.text('atlas'), again.text('forge'), again.outbox('scout').length]).toEqual(['Compare it with pgvector', 'Ship it', 1])
  })

  it('shows in one what you type in the other, and that it was sent', () => {
    const main = new Drafts('gw')
    const own = new Drafts('gw')
    const stop = main.follow()
    own.setText('atlas', 'Hello')
    own.setQuotes('atlas', [quote])
    own.save()
    told()
    expect([main.text('atlas'), main.quotes('atlas').length]).toEqual(['Hello', 1])
    own.setText('atlas', '')
    own.setQuotes('atlas', [])
    own.save()
    told()
    expect([main.text('atlas'), main.quotes('atlas').length]).toEqual(['', 0])
    stop()
  })

  it('leaves alone what you’re writing here', () => {
    const main = new Drafts('gw')
    const own = new Drafts('gw')
    const stop = main.follow()
    main.setText('atlas', 'Half a w')
    own.setText('atlas', 'Hello')
    own.save()
    told()
    expect(main.text('atlas')).toBe('Half a w')
    stop()
  })
})

describe('messages kept to send', () => {
  it('keeps what a chat holds to send beside the drafts, and forgets it on sign-out', () => {
    const drafts = new Drafts('gw')
    drafts.setOutbox('scout', [{ id: 'a', text: 'Hello', isHeld: false, outbox: 'waiting' }])
    // Written at once, not half a second later.
    expect(JSON.parse(window.localStorage.getItem(`usualbot.${draftsKey('gw')}`) ?? '{}').outbox).toEqual({ scout: [{ id: 'a', text: 'Hello', isHeld: false, outbox: 'waiting' }] })
    expect(new Drafts('gw').outbox('scout').map((item) => item.text)).toEqual(['Hello'])
    // A Bot renamed keeps it.
    drafts.move('scout', 'finder')
    drafts.save()
    expect(new Drafts('gw').outbox('finder').map((item) => item.text)).toEqual(['Hello'])
    drafts.clear()
    expect(new Drafts('gw').outbox('finder')).toEqual([])
  })
})
