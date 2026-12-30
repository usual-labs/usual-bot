// The page's own detector for dates, addresses and numbers.
import { describe, expect, it } from 'vitest'
import { calendarFile, copiedPath, detectedEvent, detectedParts, dialled, findDetected, mapsURL, masking, pathInCode, resolveDate, type DetectedItem } from '@/model/chat/detectedText'

// Sunday 13 December 2026, 09:00 local.
const reference = new Date(2026, 11, 13, 9, 0)
const kinds = (text: string) => findDetected(text, reference).map((item) => `${item.kind.type}: ${item.text}`)

describe('findDetected', () => {
  it('finds a date, an address, a number and a path in order', () => {
    const found = kinds('Come by next Thursday at 10:00 AM at 1200 Harbor Road, Oakland, CA 94607. Call (415) 555-0142 first. Notes are in /Users/Shared/Ops/notes.txt.')
    expect(found).toEqual(['date: next Thursday at 10:00 AM', 'address: 1200 Harbor Road, Oakland, CA 94607', 'phone: (415) 555-0142', 'path: /Users/Shared/Ops/notes.txt'])
  })

  it('leaves code, links and file lines alone', () => {
    const text = [
      'Run `cat /Users/Shared/a.txt` at 10:00 AM.',
      '',
      '```',
      'ssh db-1 # Thursday at 3 PM, /home/hermes/notes.txt',
      '```',
      'MEDIA:/home/hermes/report.txt',
      'See [the plan](https://example.com/2026/12/17) or https://example.com/call/4155550142.'
    ].join('\n')
    expect(kinds(text)).toEqual(['date: 10:00 AM'])
  })

  it('takes paths only under a folder that holds files', () => {
    expect(kinds('Use /model or GET /api/v1/users, and/or ~/notes.md')).toEqual(['path: ~/notes.md'])
    expect(kinds('Open file:///Users/me/a%20b.txt')[0]).toBe('path: file:///Users/me/a%20b.txt')
  })

  it('leaves now, years and short numbers be', () => {
    expect(kinds("I'm on it now. It took 2026 tries and 555 steps.")).toEqual([])
  })

  it('takes each spelling once', () => {
    expect(findDetected('Call (415) 555-0142, or (415) 555-0142 after six.', reference).filter((item) => item.kind.type === 'phone')).toHaveLength(1)
  })

  it('leaves what only looks like a number to call', () => {
    expect(kinds('The gateway is on 100.101.102.103, Hermes 1.0.2 shipped 2026-12-14, and we index 40 000 000 pages.')).toEqual(['date: 2026-12-14'])
    expect(kinds('Spring 2026 was quiet. The Brigade 3 deck is out. Sat on it.')).toEqual([])
  })

  it('finds addresses written the European way', () => {
    expect(kinds('Meet at Keizersgracht 123, 1015 CJ Amsterdam or 12 rue de Rivoli, 75001 Paris.')).toEqual(['address: Keizersgracht 123, 1015 CJ Amsterdam', 'address: 12 rue de Rivoli, 75001 Paris'])
  })

  it('finds numbers written with a country code', () => {
    expect(kinds('Ring +31 20 555 0123 or +1 415 555 0142.')).toEqual(['phone: +31 20 555 0123', 'phone: +1 415 555 0142'])
  })

  it('keeps every offset when it masks', () => {
    const text = 'Ünïçödé 👋🏽 `code` then\r\nline [link](https://x.y) done'
    const masked = masking(text)
    expect(masked).toHaveLength(text.length)
    expect(masked).not.toContain('code')
    expect(masked).not.toContain('https')
    expect(masked).toContain('done')
  })
})

describe('resolveDate', () => {
  const at = (written: string) => {
    const { date, duration, allDay } = resolveDate(written, reference)
    return { date: new Date(date), duration, allDay }
  }

  it('counts from when the message was said', () => {
    expect(at('next Thursday at 10:00 AM').date).toEqual(new Date(2026, 11, 17, 10, 0))
    expect(at('tomorrow at 3pm').date).toEqual(new Date(2026, 11, 14, 15, 0))
    expect(at('tonight at 9:30').date).toEqual(new Date(2026, 11, 13, 21, 30))
    expect(at('last Friday').date).toEqual(new Date(2026, 11, 11))
  })

  it('reads days with and without a year', () => {
    expect(at('Dec 24').date).toEqual(new Date(2026, 11, 24))
    expect(at('March 3rd').date).toEqual(new Date(2027, 2, 3))
    expect(at('14 January 2027 at noon').date).toEqual(new Date(2027, 0, 14, 12, 0))
    expect(at('2026-12-31').allDay).toBe(true)
  })

  it('gives a range its length', () => {
    const range = at('Friday 10:00–11:30 AM')
    expect(range.date).toEqual(new Date(2026, 11, 18, 10, 0))
    expect(range.duration).toBe(90 * 60_000)
  })
})

describe('detectedParts', () => {
  const item = (text: string, type: 'phone' | 'path' = 'phone'): DetectedItem => ({ text, kind: type === 'phone' ? { type, number: text } : { type, path: text }, line: '' })

  it("doesn't let a short item take the start of a longer one", () => {
    const parts = detectedParts('Logs are in /var/log/hermes; the error is in /var/log/hermes/gateway.log.', [item('/var/log/hermes', 'path'), item('/var/log/hermes/gateway.log', 'path')])
    expect(parts.filter((part) => part.item !== null).map((part) => `${part.text} → ${part.item}`)).toEqual(['/var/log/hermes → 0', '/var/log/hermes/gateway.log → 1'])
  })

  it('marks whole words only', () => {
    expect(detectedParts('5550142 and 555-0142', [item('555-0142')]).filter((part) => part.item !== null)).toHaveLength(1)
    expect(detectedParts('No numbers here', [item('555-0142')])).toEqual([{ text: 'No numbers here', item: null }])
  })
})

describe('detectedEvent', () => {
  it('makes a date without a time a whole day', () => {
    const day: DetectedItem = { text: 'December 17', kind: { type: 'date', date: new Date(2026, 11, 17, 12).getTime(), duration: 0, allDay: true }, line: 'The visit is on December 17' }
    const event = detectedEvent(day)!
    expect(event.allDay).toBe(true)
    expect(event.end.getTime() - event.start.getTime()).toBe(86_400_000)
    expect(event.title).toBe('The visit is on December 17')
    const file = calendarFile(event, new Date(), 'test')
    expect(file).toContain('DTSTART;VALUE=DATE:20261217')
    expect(file).toContain('SUMMARY:The visit is on December 17\r\n')
  })

  it('makes a time an hour long, written in UTC', () => {
    const noon = new Date(1_800_000_000_000)
    const timed: DetectedItem = { text: 'at 10:00', kind: { type: 'date', date: noon.getTime(), duration: 0, allDay: false }, line: '' }
    const event = detectedEvent(timed)!
    expect(event.end.getTime() - event.start.getTime()).toBe(3_600_000)
    expect(event.title).toBe('at 10:00')
    expect(calendarFile(event, noon, 'test')).toContain('DTSTART:20270115T080000Z')
  })

  it('escapes titles', () => {
    const item: DetectedItem = { text: 'at 10:00', kind: { type: 'date', date: Date.now(), duration: 0, allDay: false }, line: 'Lunch; then, docs' }
    expect(calendarFile(detectedEvent(item)!, new Date(), 'test')).toContain('SUMMARY:Lunch\\; then\\, docs')
  })
})

describe('pathInCode', () => {
  it('finds a file with its folder, without the line after it', () => {
    expect(pathInCode('/Users/me/plan.md')).toEqual({ path: '/Users/me/plan.md', isRelative: false })
    expect(pathInCode('~/reports/q3.pdf')).toEqual({ path: '~/reports/q3.pdf', isRelative: false })
    expect(pathInCode('src/app/main.ts:42:7')).toEqual({ path: 'src/app/main.ts', isRelative: true })
    expect(pathInCode('./notes.md')).toEqual({ path: './notes.md', isRelative: true })
    expect(pathInCode('.github/workflows/ci.yml')?.path).toBe('.github/workflows/ci.yml')
  })

  it('leaves what isn’t a file, or could be anywhere', () => {
    for (const code of ['notes.md', '/model', 'src/app/', 'application/json', '1.5/2.0', 'https://example.com/a.html', 'docs.example.com/a.html', 'cat a/b.txt', '@scope/pkg.js', 'src/*.ts', '<name>/a.md', '$HOME/a.md']) {
      expect(pathInCode(code), code).toBeNull()
    }
  })
})

describe('actions', () => {
  it('copies a path as written, a file address read', () => {
    expect(copiedPath('~/reports/q3.md')).toBe('~/reports/q3.md')
    expect(copiedPath('file:///Users/me/a%20b.txt')).toBe('/Users/me/a b.txt')
  })

  it('opens an address in Maps and calls a number by its digits', () => {
    expect(mapsURL('1200 Harbor Road\nOakland')).toBe('https://maps.apple.com/?q=1200%20Harbor%20Road%2C%20Oakland')
    expect(dialled('+1 (415) 555-0142')).toBe('+14155550142')
  })
})
