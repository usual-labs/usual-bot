import { describe, expect, it, vi } from 'vitest'
import { widgetFrameHTML, widgetFramePolicy, widgetThemeCSS } from '@shared/widgetFrame'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { WidgetAck } from '@/model/chat/widgetIntent'
import { isReplaced, widgetSuccession } from '@/features/thread/transcriptRows'
import { openableURL } from '@/model/chat/pageLink'
import { firstHeight, loadStep, type WidgetHost, WidgetSession, type WidgetPhase } from '@/features/thread/widgetBridge'

describe('the frame’s size', () => {
  it('starts at the height attribute, within limits', () => {
    expect(firstHeight()).toBe(280)
    expect(firstHeight(480)).toBe(480)
    expect(firstHeight(20)).toBe(120)
    expect(firstHeight(9000)).toBe(1200)
  })

  it('checks size reports before they move anything, and takes the width once', () => {
    const resized = vi.fn()
    const session = new WidgetSession({ send: null, open: () => {}, resized })
    const reply = vi.fn()
    session.receive({ type: 'size', height: 312.4, width: 280 }, reply)
    expect([session.pageHeight, session.pageWidth, session.height]).toEqual([312, 280, 312])
    session.receive({ type: 'size', height: -5, width: 10 }, reply)
    session.receive({ type: 'size', height: Number.POSITIVE_INFINITY, width: 0 }, reply)
    session.receive({ type: 'size', height: 'tall' } as never, reply)
    // Within the tolerance, and the width doesn't follow: a page sized to its frame can't creep.
    session.receive({ type: 'size', height: 315, width: 200 }, reply)
    expect([session.pageHeight, session.pageWidth]).toEqual([312, 280])
    expect(resized).toHaveBeenCalledTimes(1)
    session.receive({ type: 'size', height: 5000, width: 0 }, reply)
    expect([session.height, session.scrolls]).toEqual([1200, true])
  })
})

describe('loading', () => {
  const step = (phase: WidgetPhase, options: { runs?: boolean; online?: boolean; stale?: boolean; replaced?: boolean } = {}) =>
    loadStep(phase, options.runs ?? true, options.online ?? true, options.stale ?? false, options.replaced ?? false)
  const loaded: WidgetPhase = { kind: 'loaded', html: '<p>hi</p>' }

  it('loads a failed or waiting page when the gateway is back', () => {
    expect(step({ kind: 'failed', reason: 'Not connected' }, { online: false })).toBe('waitForGateway')
    expect(step({ kind: 'failed', reason: 'Not connected' })).toBe('load')
    expect(step({ kind: 'offline' })).toBe('load')
    expect(step({ kind: 'loading' }, { online: false })).toBe('waitForGateway')
  })

  it('reads a page again only after a turn in its chat, and only online', () => {
    expect(step(loaded)).toBe('keep')
    expect(step(loaded, { online: false })).toBe('keep')
    expect(step(loaded, { stale: true })).toBe('load')
    expect(step(loaded, { online: false, stale: true })).toBe('keep')
    expect(step({ kind: 'loading' }, { runs: false })).toBe('keep')
  })

  it('keeps what a replaced page shows, and says so for one not read yet', () => {
    expect(step(loaded, { stale: true, replaced: true })).toBe('keep')
    expect(step({ kind: 'loading' }, { replaced: true })).toBe('replaced')
    expect(step({ kind: 'offline' }, { online: false, replaced: true })).toBe('replaced')
  })
})

describe('succession', () => {
  const reply = (id: number, file: string, member?: string): TranscriptItem => {
    const text = `Take ${id}:\n::preview{file="${file}"}`
    return { id, content: member ? { kind: 'member', id: member, text } : { kind: 'assistant', text }, rowId: null, reactions: [], date: null }
  }

  it('replaces a Bot’s earlier widgets when it reuses their file', () => {
    const succession = widgetSuccession([reply(0, 'hook.html'), reply(1, 'hook.html'), reply(2, 'hook.html')])
    expect(isReplaced(succession, 'hook.html', 0, null)).toBe(true)
    expect(isReplaced(succession, 'hook.html', 1, null)).toBe(true)
    expect(isReplaced(succession, 'hook.html', 2, null)).toBe(false)
  })

  it('leaves other files, other room members and fenced directives alone', () => {
    const succession = widgetSuccession([reply(0, 'hook.html', 'cmo'), reply(1, 'chart.html'), reply(2, 'hook.html', 'writer')])
    expect(isReplaced(succession, 'hook.html', 0, 'cmo')).toBe(false)
    expect(isReplaced(succession, 'chart.html', 1, null)).toBe(false)
    const fenced: TranscriptItem = { id: 3, content: { kind: 'assistant', text: '```\n::preview{file="chart.html"}\n```' }, rowId: null, reactions: [], date: null }
    expect(isReplaced(widgetSuccession([reply(1, 'chart.html'), fenced]), 'chart.html', 1, null)).toBe(false)
  })
})

describe('messages from the page', () => {
  function session(send: WidgetHost['send'] = vi.fn(async (): Promise<WidgetAck> => ({ ok: true }))) {
    let now = 10_000
    const open = vi.fn()
    const host: WidgetHost = { send, open, resized: () => {}, now: () => now }
    return { widget: new WidgetSession(host), open, send, later: (ms: number) => (now += ms) }
  }
  const answers = () => {
    const got: Array<[number, WidgetAck]> = []
    return { got, reply: (id: number, ack: WidgetAck) => got.push([id, ack]) }
  }

  it('sends a prompt only right after a tap in the page, and one per tap', async () => {
    const { widget, send, later } = session()
    const { got, reply } = answers()
    widget.receive({ type: 'send', id: 1, body: 'Show the logs' }, reply)
    expect(got[0][1]).toMatchObject({ ok: false, error: 'undelivered', reason: 'needs_tap' })
    widget.receive({ type: 'tap' }, reply)
    widget.receive({ type: 'send', id: 2, body: '  Show the logs  ' }, reply)
    expect(send).toHaveBeenCalledWith('Show the logs')
    await Promise.resolve()
    expect(got[1]).toEqual([2, { ok: true }])
    later(1500)
    widget.receive({ type: 'send', id: 3, body: 'Again' }, reply)
    expect(got[2][1]).toMatchObject({ reason: 'needs_tap' })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('refuses an empty or long prompt, and a tap from before the page loaded again', () => {
    const { widget } = session()
    const { got, reply } = answers()
    widget.receive({ type: 'tap' }, reply)
    widget.receive({ type: 'send', id: 1, body: '   ' }, reply)
    widget.receive({ type: 'send', id: 2, body: 'x'.repeat(501) }, reply)
    expect(got.map(([, ack]) => ack.error)).toEqual(['invalid', 'too_long'])
    widget.reset()
    widget.receive({ type: 'send', id: 3, body: 'Hi' }, reply)
    expect(got[2][1]).toMatchObject({ reason: 'needs_tap' })
  })

  it('can’t send in a room', () => {
    const { widget } = session(null)
    const { got, reply } = answers()
    widget.receive({ type: 'tap' }, reply)
    widget.receive({ type: 'send', id: 7, body: 'Hi' }, reply)
    expect(got).toEqual([[7, { ok: false, error: 'undelivered', reason: 'room', message: 'This page can’t send messages here.' }]])
  })

  it('says a prompt didn’t go when the chat couldn’t take it', async () => {
    const { widget } = session(vi.fn(async (): Promise<WidgetAck> => Promise.reject(new Error('offline'))))
    const { got, reply } = answers()
    widget.receive({ type: 'tap' }, reply)
    widget.receive({ type: 'send', id: 4, body: 'Hi' }, reply)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(got).toEqual([[4, { ok: false, error: 'undelivered' }]])
  })

  it('opens only web and mail addresses', () => {
    const { widget, open, later } = session()
    const { reply } = answers()
    for (const url of ['https://hermes.example.com/docs', 'mailto:ops@example.com', 'javascript:alert(1)', 'file:///etc/passwd', '/relative', 'data:text/html,hi']) {
      later(300)
      widget.receive({ type: 'tap' }, reply)
      widget.receive({ type: 'open', url }, reply)
    }
    expect(open.mock.calls.map(([url]) => url)).toEqual(['https://hermes.example.com/docs', 'mailto:ops@example.com'])
    expect(openableURL('http://100.101.102.103:9119/')).toBe('http://100.101.102.103:9119/')
  })

  it('opens a link only right after a tap in the page, and one per tap', () => {
    const { widget, open, later } = session()
    const { reply } = answers()
    const link = (n: number) => widget.receive({ type: 'open', url: `https://hermes.example.com/${n}` }, reply)
    link(1)
    widget.receive({ type: 'tap' }, reply)
    link(2)
    link(3)
    later(1000)
    widget.receive({ type: 'tap' }, reply)
    later(3100)
    link(4)
    expect(open.mock.calls).toEqual([['https://hermes.example.com/2']])
  })
})

describe('the frame', () => {
  it('runs with a policy of its own, never inside another site, and sends nothing to forms', () => {
    expect(widgetFramePolicy).toContain("frame-ancestors 'self'")
    expect(widgetFramePolicy).toContain("form-action 'none'")
    expect(widgetFramePolicy).toContain("default-src 'none'")
    expect(widgetFrameHTML).toContain('<script')
  })

  it('reads the page’s messages through a getter the widget can’t swap, so it never sees the port', () => {
    // A widget redefining MessageEvent.prototype.data would otherwise run as the port's handler reads
    // it, with the port as `this.target`, and could send without a tap.
    expect(widgetFrameHTML).toContain('dataOf=Object.getOwnPropertyDescriptor(MessageEvent.prototype,"data").get')
    expect(widgetFrameHTML).not.toMatch(/var m=e\.data/)
  })

  it('gives the page Hermes’s theme names first', () => {
    const css = widgetThemeCSS({ dark: true, foreground: 'rgb(255 255 255)', mutedForeground: 'rgb(128 128 128 / 0.5)', accent: 'red', border: 'gray', card: 'black', fontSize: 15 })
    expect(css.startsWith(':root{color-scheme:dark;--foreground:rgb(255 255 255);')).toBe(true)
  })
})
