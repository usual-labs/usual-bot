/** The document an artifact runs in: what it may load, and what its page can call (shared/artifactFrame.ts). */
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { artifactFrameAddress, artifactFrameHTML, artifactFramePolicy, artifactLibraries, artifactThemeCSS, artifactVersion } from '@shared/artifactFrame'
import { widgetFrameHTML } from '@shared/widgetFrame'

const rule = (policy: string, name: string) => policy.split('; ').find((each) => each.startsWith(`${name} `))

describe('what it may load', () => {
  it('is the libraries the plugin tells Bots about', () => {
    const python = readFileSync(new URL('../../../Integrations/usual-bot/artifacts.py', import.meta.url), 'utf8')
    const listed = /^LIBRARIES = \((.*)\)$/m.exec(python)?.[1].match(/[\w.-]+\.[a-z]+/g)
    expect(listed).toEqual([...artifactLibraries])
  })

  it('is no picture, data or page from anywhere without a site you let it', () => {
    const policy = artifactFramePolicy([])
    expect(rule(policy, 'img-src')).toBe('img-src data: blob:')
    expect(rule(policy, 'frame-src')).toBe("frame-src 'none'")
    expect(rule(policy, 'connect-src')).not.toContain('https:' + ' ')
    expect(policy).not.toMatch(/https:(?!\/\/)/)
  })

  it('takes a site you let it, and nothing that isn’t one', () => {
    const policy = artifactFramePolicy(['api.weather.example', "evil.example; script-src *", 'https://a.example', 'localhost', '', '*'])
    for (const name of ['connect-src', 'img-src', 'frame-src', 'script-src']) expect(rule(policy, name)).toContain('https://api.weather.example')
    expect(policy).not.toMatch(/evil|localhost|\*|a\.example/)
    expect(artifactFrameAddress(['api.weather.example', 'a b'])).toBe('/api/artifact-frame?sites=api.weather.example')
    expect(artifactFrameAddress([])).toBe('/api/artifact-frame')
  })
})

describe('what text that lands in a page can’t do', () => {
  it('is run anything: a row shown as HTML brings no `onclick`, and no button that writes to the Bot', () => {
    expect(rule(artifactFramePolicy([]), 'script-src-attr')).toBe("script-src-attr 'none'")
    expect(rule(artifactFramePolicy(['api.weather.example']), 'script-src-attr')).toBe("script-src-attr 'none'")
    expect(artifactFrameHTML).not.toContain('data-hermes-send')
    // A widget has no data of its own, and its guide offers this.
    expect(widgetFrameHTML).toContain('data-hermes-send')
  })
})

/** Runs the frame's bootstrap with just enough of a browser: a port, a document that takes what's written, and a page. */
function run(page: (window: Record<string, never>) => void) {
  const said: Array<Record<string, unknown>> = []
  const listeners: Record<string, Array<(event: unknown) => void>> = {}
  class EventTarget {
    addEventListener(type: string, listener: (event: unknown) => void) {
      ;(listeners[type] ??= []).push(listener)
    }
  }
  class MessagePort {
    onmessage: ((event: unknown) => void) | null = null
    postMessage(message: Record<string, unknown>) {
      said.push(message)
    }
  }
  class MessageEvent {
    constructor(private readonly held: unknown) {}
    get data() {
      return this.held
    }
  }
  const body = { innerText: '', querySelector: () => null }
  class Document {
    body = body
    open() {
      // As a browser does: what was listened for goes.
      for (const type of Object.keys(listeners)) delete listeners[type]
    }
    write(text: string) {
      if (text === '<page>') page(window as never)
    }
    close() {}
    createElement() {}
    getElementById() {}
  }
  class Element {
    closest() {}
    getAttribute() {}
    getBoundingClientRect() {}
  }
  const window: Record<string, unknown> = { EventTarget, MessagePort, MessageEvent, Document, Element, Reflect, Object, Array, String, Math, JSON, Error, WeakSet, Promise, Date, setTimeout: (act: () => void) => act(), clearTimeout: () => {}, document: new Document(), parent: 'app', RTCPeerConnection: class {}, webkitRTCPeerConnection: class {} }
  window.window = window
  Object.setPrototypeOf(window, EventTarget.prototype)
  const script = artifactFrameHTML.slice(artifactFrameHTML.indexOf('<script>') + '<script>'.length, artifactFrameHTML.lastIndexOf('</script>'))
  runInNewContext(script, window)
  const port = new MessagePort()
  for (const listener of listeners.message) listener({ source: 'app', data: { type: 'usualbot:init', html: '<page>', css: '', canSend: true, maxLength: 500 }, ports: [port] })
  return { said, body, hear: (message: unknown) => port.onmessage?.(new MessageEvent(message)), fire: (type: string, event: unknown) => listeners[type]?.forEach((listener) => listener(event)) }
}

type Page = { artifact: { query: (sql: string, params?: unknown) => Promise<unknown>; run: (sql: string, params?: unknown) => Promise<unknown>; batch: (list: unknown[]) => Promise<unknown>; onChange: (heard: () => void) => void } }

describe('what its page can call', () => {
  it('reads rows as objects, and changes with what changed', async () => {
    const got: unknown[] = []
    const frame = run((window) => {
      const { artifact } = window as unknown as Page
      void artifact.query('SELECT id, title FROM cards WHERE lane = ?', ['todo']).then((rows) => got.push(rows))
      void artifact.run('INSERT INTO cards (title) VALUES (?)', ['Film']).then((change) => got.push(change))
      void artifact.batch([['DELETE FROM cards'], ['INSERT INTO cards DEFAULT VALUES', undefined]]).then((changes) => got.push(changes))
    })
    expect(frame.said).toEqual([
      { type: 'ask', id: 1, statements: [['SELECT id, title FROM cards WHERE lane = ?', ['todo']]], write: false },
      { type: 'ask', id: 2, statements: [['INSERT INTO cards (title) VALUES (?)', ['Film']]], write: true },
      { type: 'ask', id: 3, statements: [['DELETE FROM cards', null], ['INSERT INTO cards DEFAULT VALUES', null]], write: true }
    ])
    frame.hear({ type: 'answer', id: 1, answers: [{ columns: ['id', 'title'], rows: [[1, 'Site'], [2, null]], changes: 0, last_id: null }] })
    frame.hear({ type: 'answer', id: 2, answers: [{ columns: [], rows: [], changes: 1, last_id: 7 }] })
    frame.hear({ type: 'answer', id: 3, answers: [{ columns: [], rows: [], changes: 2 }, { columns: [], rows: [], changes: 1, last_id: 8 }] })
    await new Promise((resolve) => setTimeout(resolve))
    expect(got).toEqual([
      [{ id: 1, title: 'Site' }, { id: 2, title: null }],
      { changes: 1, lastId: 7, rows: [] },
      [{ changes: 2, lastId: null, rows: [] }, { changes: 1, lastId: 8, rows: [] }]
    ])
  })

  it('says which version of it this is, for a page that can do without what’s newer', () => {
    let version: unknown
    run((window) => (version = (window as unknown as { artifact: { version: number } }).artifact.version))
    expect(version).toBe(artifactVersion)
  })

  it('has no WebRTC, which goes past the rules on what it may reach', () => {
    let left: string[] | null = null
    run((window) => (left = Object.keys(window).filter((name) => /RTC/.test(name))))
    expect(left).toEqual([])
  })

  it('says why something was refused, and hears when someone else changed the data', async () => {
    let words = ''
    let heard = 0
    const frame = run((window) => {
      const { artifact } = window as unknown as Page
      artifact.run('DROP TABLE cards').catch((error: Error) => (words = error.message))
      artifact.onChange(() => (heard += 1))
    })
    frame.hear({ type: 'answer', id: 1, error: 'You’re offline.', isOffline: true })
    frame.hear({ type: 'changed' })
    await new Promise((resolve) => setTimeout(resolve))
    expect([words, heard]).toEqual(['You’re offline.', 1])
  })

  it('reports what nothing caught, with whether there’s anything to see, but not being offline', async () => {
    let offline: unknown
    const frame = run((window) => {
      ;(window as unknown as Page).artifact.query('SELECT 1').catch((error: unknown) => (offline = error))
    })
    frame.hear({ type: 'answer', id: 1, error: 'You’re offline.', isOffline: true })
    await new Promise((resolve) => setTimeout(resolve))
    frame.fire('unhandledrejection', { reason: offline })
    expect(frame.said.filter(({ type }) => type === 'failed')).toEqual([])
    frame.fire('error', { target: { tagName: 'SCRIPT', src: 'https://esm.sh/gone' } })
    frame.body.innerText = 'Three cards'
    frame.fire('error', { target: null, error: new TypeError('x is not a function'), lineno: 12 })
    expect(frame.said.filter(({ type }) => type === 'failed')).toEqual([
      { type: 'failed', message: 'Couldn’t load https://esm.sh/gone', line: 0, isBlank: true },
      { type: 'failed', message: 'x is not a function', line: 12, isBlank: false }
    ])
  })
})

it('leaves an inline widget without data of its own', () => {
  expect(widgetFrameHTML).not.toContain('artifact')
  expect(artifactThemeCSS({ dark: true, foreground: '#fff', mutedForeground: '#999', accent: '#39f', border: '#333', card: '#222', background: '#111', fontSize: 15 })).toContain('--background:#111')
})
