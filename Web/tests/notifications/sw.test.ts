/**
 * public/sw.js, run with a stand-in `self`: what a push shows, when it stays quiet, where a click
 * goes, and signing up again when the browser renews a subscription. Port of the parts of
 * UsualTests/NotificationServiceTests.swift a browser has.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8')

interface FakeWindow {
  url: string
  focused: boolean
  visibilityState: 'visible' | 'hidden'
  messages: unknown[]
  focusCalls: number
  postMessage(message: unknown): void
  focus(): Promise<void>
}

function window(url: string, fields: Partial<FakeWindow> = {}): FakeWindow {
  const made: FakeWindow = {
    url,
    focused: false,
    visibilityState: 'hidden',
    messages: [],
    focusCalls: 0,
    postMessage: (message) => made.messages.push(message),
    focus: async () => {
      made.focusCalls++
    },
    ...fields
  }
  return made
}

interface WorkerAPI {
  scopeParts(scope: string): { gateway?: string; device?: string }
  chatPath(gateway: string | null, chat: string | null): string
  chatOf(url: string): { gateway: string; chat: string } | null
  notificationFor(payload: Record<string, unknown>, gateway: string | null, names: Record<string, string>, max?: number, bots?: Record<string, { name: string; picture: string }> | null): { title: string; options: Record<string, unknown> }
  choiceTitle(choice: string): string
  responseFor(action: string, data: unknown): unknown
  onNotificationClick(event: { action: string; notification: { data: unknown; close(): void } }): Promise<void>
  takeShare(request: Request): Promise<Response>
  onPush(event: { data: { json(): unknown; text(): string } | null }): Promise<void>
  openChat(data: unknown): Promise<void>
  resubscribe(event: Record<string, unknown>): Promise<void>
  onFetch(event: { request: { method: string; url: string; mode: string }; respondWith(response: unknown): void }): void
}

function worker({ scope = 'https://bot.example.com/push/gw/device-1/', windows = [] as FakeWindow[], state = { badge: 0, names: { gw: 'Work' } } } = {}) {
  const shown: Array<{ title: string; options: Record<string, unknown>; closed?: boolean }> = []
  const opened: string[] = []
  const badges: number[] = []
  const fetched: Array<{ url: string; init?: RequestInit }> = []
  const subscribedWith: unknown[] = []
  const stores = new Map<string, Map<string, Response>>()
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>()
      stores.set(name, store)
      return {
        match: async (key: string) => store.get(key)?.clone(),
        put: async (key: string, response: Response) => void store.set(key, response),
        delete: async (key: string) => store.delete(key),
        keys: async () => [...store.keys()]
      }
    }
  }
  stores.set('usualbot-state', new Map([['/__usualbot/state', new Response(JSON.stringify(state))]]))
  const fetch = async (target: string | { url: string }, init?: RequestInit) => {
    const url = typeof target === 'string' ? target : target.url
    fetched.push({ url, init })
    if (url.endsWith('/web-push')) return new Response(JSON.stringify({ key: 'BAEC' }))
    return new Response('{}')
  }
  const self: Record<string, unknown> = {
    location: new URL(scope),
    registration: {
      scope,
      showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }),
      getNotifications: async ({ tag }: { tag?: string } = {}) =>
        shown.filter((item) => !item.closed && (tag === undefined || item.options.tag === tag)).map((item) => ({ close: () => void (item.closed = true) })),
      pushManager: {
        subscribe: async (options: unknown) => {
          subscribedWith.push(options)
          return { toJSON: () => ({ endpoint: 'https://push.example.com/renewed', keys: { p256dh: 'P', auth: 'A' } }) }
        }
      }
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async (url: string) => void opened.push(url)
    },
    navigator: { setAppBadge: async (count: number) => void badges.push(count) }
  }
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch)
  const api = self.usualBotWorker as WorkerAPI
  const badge = async () => {
    const response = await (await caches.open('usualbot-state')).match('/__usualbot/state')
    return ((await response?.json()) as { badge: number }).badge
  }
  const kept = async (key: string) => {
    const response = await (await caches.open('usualbot-state')).match(key)
    return response ? ((await response.json()) as Record<string, unknown>) : null
  }
  const stored = (name: string) => stores.get(name) ?? new Map<string, Response>()
  return { api, shown, opened, badges, fetched, subscribedWith, badge, kept, stored }
}

const push = (payload: Record<string, unknown>) => ({ data: { json: () => payload, text: () => JSON.stringify(payload) } })

describe('addresses', () => {
  it('reads the gateway and device from a push registration’s scope', () => {
    const { api } = worker()
    expect(api.scopeParts('https://bot.example.com/push/gw%201/device-1/')).toEqual({ gateway: 'gw 1', device: 'device-1' })
    expect(api.scopeParts('https://bot.example.com/')).toEqual({})
  })

  it('makes and reads the page’s address for a chat or a room', () => {
    const { api } = worker()
    expect(api.chatPath('gw', 'forge')).toBe('/g/gw/c/forge')
    expect(api.chatPath('gw', 'room:abc')).toBe('/g/gw/r/abc')
    expect(api.chatPath('gw', null)).toBe('/g/gw')
    expect(api.chatPath(null, 'forge')).toBe('/')
    expect(api.chatOf('https://bot.example.com/g/gw/r/abc?m=4')).toEqual({ gateway: 'gw', chat: 'room:abc' })
    expect(api.chatOf('https://bot.example.com/g/gw/c/forge/profile')).toEqual({ gateway: 'gw', chat: 'forge' })
    expect(api.chatOf('https://bot.example.com/settings')).toBeNull()
  })
})

describe('notificationFor', () => {
  it('shows what the plugin sent, tagged per chat, quiet when sound is off', () => {
    const { api } = worker()
    const { title, options } = api.notificationFor({ title: 'Forge', body: 'Done.', chat: 'forge', kind: 'message', tag: 'gw/forge', sound: false, sent_at: 1_700_000_000.25 }, 'gw', { gw: 'Work' })
    expect(title).toBe('Forge')
    expect(options).toMatchObject({ body: 'Done.', silent: true, tag: 'gw/forge', renotify: true, timestamp: 1_700_000_000_250 })
    expect(options.data).toEqual({ gateway: 'gw', chat: 'forge', kind: 'message', prompt: null, ask: null })
  })

  it('says which gateway with two, as the Mac’s subtitle does', () => {
    const { api } = worker()
    expect(api.notificationFor({ title: 'Forge', body: 'Done.' }, 'gw', { gw: 'Work', other: 'Home' }).options.body).toBe('Work · Done.')
    expect(api.notificationFor({}, null, {}).title).toBe('Usual Bot')
  })

  it('shows a message with the picture and name of the Bot that spoke', () => {
    const { api } = worker()
    const bots = { forge: { name: 'Forge', picture: 'data:image/png;base64,Zg==' }, scribe: { name: 'Scribe', picture: 'data:image/png;base64,cw==' }, two: { name: 'Scribe', picture: 'data:image/png;base64,dA==' } }
    const shown = (payload: Record<string, unknown>) => {
      const { title, options } = api.notificationFor(payload, 'gw', { gw: 'Work' }, 0, bots)
      return [title, options.body, options.icon]
    }
    expect(shown({ kind: 'message', chat: 'forge', title: 'Forge', body: 'Done.' })).toEqual(['Forge', 'Done.', bots.forge.picture])
    expect(shown({ kind: 'message', chat: 'room:launch', title: 'Launch', body: 'Forge: Done.' })).toEqual(['Forge', 'Launch · Done.', bots.forge.picture])
    // Two Bots of one name can't be told apart, and a request keeps the app's icon.
    expect(shown({ kind: 'message', chat: 'room:launch', title: 'Launch', body: 'Scribe: Done.' })).toEqual(['Launch', 'Scribe: Done.', '/icon-192.png'])
    expect(shown({ kind: 'needs_you', chat: 'forge', title: 'Forge needs you', body: 'May I?' })).toEqual(['Forge needs you', 'May I?', '/icon-192.png'])
  })
})

describe('onPush', () => {
  it('shows the notification, counts it on the icon while no page shows, and tells open pages', async () => {
    const hidden = window('https://bot.example.com/g/gw/c/scribe')
    const { api, shown, badges, badge } = worker({ windows: [hidden] })
    await api.onPush(push({ title: 'Forge', body: 'Done.', chat: 'forge', kind: 'message', gateway: 'gw' }))
    expect(shown.map((item) => item.title)).toEqual(['Forge'])
    expect(badges).toEqual([1])
    expect(await badge()).toBe(1)
    expect(hidden.messages).toEqual([{ type: 'usualbot:pushed', gateway: 'gw' }])
  })

  it('stays quiet about the chat you’re reading in a tab in front', async () => {
    const reading = window('https://bot.example.com/g/gw/c/forge', { focused: true, visibilityState: 'visible' })
    const { api, shown } = worker({ windows: [reading] })
    await api.onPush(push({ title: 'Forge', body: 'Done.', chat: 'forge', kind: 'message' }))
    // Safari ends a subscription after three pushes that show nothing: one shows, silent, and goes at once.
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ closed: true, options: { silent: true } })
    expect(reading.messages).toEqual([{ type: 'usualbot:push', gateway: 'gw', chat: 'forge' }])
  })

  it('still alerts for another gateway’s chat of the same name', async () => {
    const reading = window('https://bot.example.com/g/home/c/forge', { focused: true, visibilityState: 'visible' })
    const { api, shown, badges } = worker({ windows: [reading] })
    await api.onPush(push({ title: 'Forge', body: 'Done.', chat: 'forge', kind: 'message', gateway: 'gw' }))
    expect(shown).toHaveLength(1)
    // A page shows: it counts its own.
    expect(badges).toEqual([])
  })

  it('doesn’t count a request, or a reply still being written', async () => {
    const { api, shown, badges } = worker()
    await api.onPush(push({ title: 'Forge needs you', body: 'Allow?', chat: 'forge', kind: 'needs_you' }))
    await api.onPush(push({ title: 'Forge', body: 'Working…', chat: 'forge', kind: 'message', interim: true }))
    expect(shown).toHaveLength(2)
    expect(badges).toEqual([])
  })

  it('shows a push that isn’t JSON as its text', async () => {
    const { api, shown } = worker()
    await api.onPush({ data: { json: () => JSON.parse('not json'), text: () => 'Hello' } })
    expect(shown[0]).toMatchObject({ title: 'Usual Bot', options: { body: 'Hello' } })
  })
})

describe('openChat', () => {
  it('brings an open tab forward and lets the page open the chat', async () => {
    const tab = window('https://bot.example.com/g/gw/c/scribe', { visibilityState: 'visible' })
    const { api, opened } = worker({ windows: [window('https://bot.example.com/settings'), tab] })
    await api.openChat({ gateway: 'gw', chat: 'room:abc' })
    expect(tab.focusCalls).toBe(1)
    expect(tab.messages).toEqual([{ type: 'usualbot:open', gateway: 'gw', chat: 'room:abc' }])
    expect(opened).toEqual([])
  })

  it('opens a new window at the chat when no tab is open', async () => {
    const { api, opened } = worker()
    await api.openChat({ gateway: 'gw', chat: 'room:abc' })
    expect(opened).toEqual(['/g/gw/r/abc'])
  })
})

describe('resubscribe', () => {
  it('sends the renewed subscription to the gateway', async () => {
    const { api, fetched } = worker()
    await api.resubscribe({ newSubscription: { toJSON: () => ({ endpoint: 'https://push.example.com/new', keys: { p256dh: 'P', auth: 'A' } }) } })
    expect(fetched).toHaveLength(1)
    expect(fetched[0].url).toBe('/api/gateways/gw/http/api/plugins/usual-bot/devices/device-1')
    expect(fetched[0].init?.method).toBe('PUT')
    expect(JSON.parse(String(fetched[0].init?.body))).toEqual({ subscription: { endpoint: 'https://push.example.com/new', keys: { p256dh: 'P', auth: 'A' } } })
  })

  it('subscribes again with the gateway’s key when the browser gave no new one', async () => {
    const { api, fetched, subscribedWith } = worker()
    await api.resubscribe({ oldSubscription: null, newSubscription: null })
    expect(fetched.map((call) => call.url)).toEqual(['/api/gateways/gw/http/api/plugins/usual-bot/web-push', '/api/gateways/gw/http/api/plugins/usual-bot/devices/device-1'])
    const options = subscribedWith[0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array }
    expect(options.userVisibleOnly).toBe(true)
    expect([...options.applicationServerKey]).toEqual([4, 1, 2])
  })

  it('does nothing in the app’s own registration', async () => {
    const { api, fetched } = worker({ scope: 'https://bot.example.com/' })
    await api.resubscribe({ newSubscription: null })
    expect(fetched).toEqual([])
  })
})

describe('onFetch', () => {
  function request(url: string, mode = 'no-cors', method = 'GET') {
    const responded: unknown[] = []
    return { event: { request: { url, mode, method }, respondWith: (response: unknown) => void responded.push(response) }, responded }
  }

  it('keeps the page and build files in the app’s registration, never the API', () => {
    const { api } = worker({ scope: 'https://bot.example.com/' })
    for (const [url, mode, answers] of [
      ['https://bot.example.com/g/gw/c/forge', 'navigate', true],
      ['https://bot.example.com/assets/index-abc.js', 'no-cors', true],
      ['https://bot.example.com/manifest.webmanifest', 'no-cors', true],
      ['https://bot.example.com/api/app', 'cors', false],
      ['https://cdn.example.com/x.js', 'no-cors', false]
    ] as const) {
      const { event, responded } = request(url, mode)
      api.onFetch(event)
      expect(responded.length > 0, url).toBe(answers)
    }
  })

  it('leaves fetches alone in a push registration', () => {
    const { api } = worker()
    const { event, responded } = request('https://bot.example.com/g/gw', 'navigate')
    api.onFetch(event)
    expect(responded).toEqual([])
  })
})

describe('answering from a notification', () => {
  const approval = { title: 'Forge needs you', body: 'Wants to run “psql”', kind: 'needs_you', chat: 'forge', prompt: 'p1', ask: { kind: 'approval', allows_once: true } }
  const question = { ...approval, prompt: 'p2', ask: { kind: 'question', choices: ['Search that keeps up', 'Find anything in your docs'] } }
  const actions = (payload: Record<string, unknown>, max = 2) => {
    const { api } = worker()
    return (api.notificationFor(payload, 'gw', {}, max).options.actions as Array<{ action: string; title: string }> | undefined)?.map((item) => `${item.action}:${item.title}`)
  }

  it('offers Allow once and Don’t allow, or Don’t allow alone', () => {
    expect(actions(approval)).toEqual(['allow:Allow Once', 'deny:Don’t Allow'])
    expect(actions({ ...approval, ask: { kind: 'approval', allows_once: false } })).toEqual(['deny:Don’t Allow'])
  })

  it('offers a question’s choices only when they all fit, and nothing where the browser has no buttons', () => {
    expect(actions(question)).toEqual(['choice.0:Search that keeps up', 'choice.1:Find anything in your docs'])
    expect(actions({ ...question, ask: { kind: 'question', choices: ['A', 'B', 'C'] } })).toBeUndefined()
    expect(actions({ ...question, ask: { kind: 'question', choices: [] } })).toBeUndefined()
    expect(actions(approval, 0)).toBeUndefined()
    // A request asked in another app's chat comes without `ask`.
    expect(actions({ ...approval, ask: undefined })).toBeUndefined()
  })

  it('cuts a long choice to one line on its button', () => {
    const { api } = worker()
    expect(api.choiceTitle('Two\nlines')).toBe('Two lines')
    const long = api.choiceTitle('x'.repeat(60))
    expect(long).toHaveLength(40)
    expect(long.endsWith('…')).toBe(true)
  })

  it('reads the answer from the button, checked against what the notification asked', () => {
    const { api } = worker()
    const data = (payload: Record<string, unknown>) => api.notificationFor(payload, 'gw', {}, 2).options.data
    expect(api.responseFor('allow', data(approval))).toEqual({ kind: 'approve', prompt: 'p1', choice: 'once' })
    expect(api.responseFor('deny', data(approval))).toEqual({ kind: 'approve', prompt: 'p1', choice: 'deny' })
    expect(api.responseFor('choice.1', data(question))).toEqual({ kind: 'pick', prompt: 'p2', index: 1, shown: 'Find anything in your docs' })
    expect(api.responseFor('choice.0', data(approval))).toBeNull()
    expect(api.responseFor('allow', data(question))).toBeNull()
    expect(api.responseFor('', data(approval))).toBeNull()
  })

  it('hands the answer to a tab on that gateway, without bringing it forward', async () => {
    const other = window('https://bot.example.com/g/home/c/default', { focused: true, visibilityState: 'visible' })
    const work = window('https://bot.example.com/g/gw')
    const { api, opened } = worker({ windows: [other, work] })
    let closed = false
    const data = api.notificationFor(approval, 'gw', {}, 2).options.data
    await api.onNotificationClick({ action: 'allow', notification: { data, close: () => void (closed = true) } })
    expect(closed).toBe(true)
    expect(work.messages).toEqual([{ type: 'usualbot:answer', gateway: 'gw', chat: 'forge', response: { kind: 'approve', prompt: 'p1', choice: 'once' } }])
    expect(other.messages).toEqual([])
    expect(work.focusCalls + other.focusCalls).toBe(0)
    expect(opened).toEqual([])
  })

  it('opens a tab on the chat with none open, and keeps the answer for it', async () => {
    const { api, opened, kept } = worker()
    const data = api.notificationFor(question, 'gw', {}, 2).options.data
    await api.onNotificationClick({ action: 'choice.0', notification: { data, close: () => undefined } })
    expect(opened).toEqual(['/g/gw/c/forge'])
    expect(await kept('/__usualbot/answer')).toMatchObject({ gateway: 'gw', chat: 'forge', response: { kind: 'pick', prompt: 'p2', index: 0, shown: 'Search that keeps up' } })
  })

  it('opens the chat for a click on the notification itself', async () => {
    const { api, opened, kept } = worker()
    const data = api.notificationFor(approval, 'gw', {}, 2).options.data
    await api.onNotificationClick({ action: '', notification: { data, close: () => undefined } })
    expect(opened).toEqual(['/g/gw/c/forge'])
    expect(await kept('/__usualbot/answer')).toBeNull()
  })
})

describe('sharing to the installed app', () => {
  const share = (form: FormData) => new Request('https://bot.example.com/share', { method: 'POST', body: form })

  it('keeps what was shared, files as they came, and opens the page to pick a chat', async () => {
    const { api, stored } = worker({ scope: 'https://bot.example.com/' })
    const form = new FormData()
    form.set('title', 'Docs search')
    form.set('text', 'Worth a look')
    form.set('url', 'https://hermes.example.com/docs')
    form.append('files', new File(['# Notes'], 'notes.md', { type: 'text/markdown' }))
    const response = await api.takeShare(share(form))
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://bot.example.com/?share=1')
    const cache = stored('usualbot-share')
    const meta = (await cache.get('/__usualbot/shared')!.clone().json()) as Record<string, unknown>
    expect(meta).toMatchObject({ title: 'Docs search', text: 'Worth a look', url: 'https://hermes.example.com/docs', files: [{ name: 'notes.md', type: 'text/markdown' }] })
    expect(await cache.get('/__usualbot/shared/0')!.clone().text()).toBe('# Notes')
  })

  it('takes the share only in the app’s registration', () => {
    const responded: unknown[] = []
    const post = { request: { method: 'POST', url: 'https://bot.example.com/share', mode: 'navigate' }, respondWith: (response: unknown) => void responded.push(response) }
    worker({ scope: 'https://bot.example.com/push/gw/device-1/' }).api.onFetch(post)
    expect(responded).toHaveLength(0)
    worker({ scope: 'https://bot.example.com/' }).api.onFetch(post)
    expect(responded).toHaveLength(1)
  })
})
