import { describe, expect, it } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { DemoMessaging } from '@/model/messaging/demoMessaging'
import { type DeniedStore, MessagingApps } from '@/model/messaging/messagingApps'
import { appliedRestart, type MessagingPlatform, platformStatus, savedRestart } from '@/model/messaging/messagingPlatform'
import { MessagingSetup, telegramIds } from '@/model/messaging/messagingSetup'

/** Answers each call from `replies` by "METHOD path", and keeps what was sent. Anything else is a 404, as a Hermes without the route answers. */
class Fake {
  replies = new Map<string, unknown>()
  failures = new Map<string, Error>()
  sent: Array<{ route: string; body: unknown }> = []
  call = async (method: string, path: string, body: unknown) => {
    const route = `${method} ${path}`
    this.sent.push({ route, body })
    const failure = this.failures.get(route)
    if (failure) throw failure
    if (!this.replies.has(route)) throw new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' })
    return this.replies.get(route)
  }
}

function memory(): DeniedStore {
  let ids: string[] = []
  return { get: () => ids, set: (next) => void (ids = next) }
}

const request = { platform: 'telegram', request_id: 'r1', user_id: '42', user_name: 'Mira', age_minutes: 6 }

function telegram(state: string | null, error: string | null = null) {
  return { platforms: [{ id: 'telegram', name: 'Telegram', enabled: true, configured: true, gateway_running: true, state, error_message: error }] }
}

function platform(state: string | null, enabled = true, error: string | null = null): MessagingPlatform {
  return { id: 'x', name: 'X', description: null, enabled, configured: true, gatewayRunning: true, state, errorMessage: error }
}

async function until(check: () => boolean) {
  for (let tries = 0; tries < 200 && !check(); tries++) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

describe('messaging apps', () => {
  it('says connected, off, or why not', () => {
    expect(platformStatus(platform('connected'))).toEqual({ kind: 'connected' })
    expect(platformStatus(platform('disabled', false))).toEqual({ kind: 'off' })
    expect(platformStatus(platform('pending_restart'))).toEqual({ kind: 'starting', detail: 'Starts when Hermes restarts.' })
    expect(platformStatus(platform('fatal', true, 'Bot token rejected\nTraceback…'))).toEqual({ kind: 'failing', detail: 'Bot token rejected' })
    expect(platformStatus(platform(null, false))).toEqual({ kind: 'off' })
  })

  it('hides both lists on a gateway without the routes', async () => {
    const apps = new MessagingApps(new Fake().call, memory())
    await apps.refresh()
    await apps.refreshPairing()
    expect(apps.phase.kind).toBe('unsupported')
    expect(apps.pairingPhase.kind).toBe('unsupported')
  })

  it('lists apps that are set up apart from the rest', async () => {
    const fake = new Fake()
    fake.replies.set('GET /api/messaging/platforms', {
      platforms: [
        { id: 'telegram', name: 'Telegram', enabled: true, configured: true, gateway_running: true, state: 'connected' },
        { id: 'discord', name: 'Discord', enabled: false, configured: true, gateway_running: true, state: 'disabled' },
        { id: 'slack', name: 'Slack', enabled: false, configured: false, gateway_running: true, state: 'disabled' }
      ]
    })
    const apps = new MessagingApps(fake.call, memory())
    await apps.refresh()
    expect(apps.phase.kind).toBe('ready')
    expect(apps.setUp.map((row) => row.id)).toEqual(['telegram', 'discord'])
    expect(apps.notSetUp.map((row) => row.id)).toEqual(['slack'])
    expect(apps.summary).toBe('Telegram')
  })

  it('approves with the request’s ID, never a code', async () => {
    const fake = new Fake()
    fake.replies.set('GET /api/pairing', { pending: [request], approved: [] })
    fake.replies.set('POST /api/pairing/approve', { ok: true })
    const apps = new MessagingApps(fake.call, memory())
    await apps.refreshPairing()
    expect(apps.requests).toHaveLength(1)
    expect(apps.summary).toBe('1 waiting')
    fake.replies.set('GET /api/pairing', { pending: [], approved: [{ platform: 'telegram', user_id: '42', user_name: 'Mira' }] })
    await apps.approve(apps.requests[0])
    expect(fake.sent.find((call) => call.route === 'POST /api/pairing/approve')?.body).toEqual({ platform: 'telegram', request_id: 'r1' })
    expect(apps.requests).toEqual([])
    expect(apps.paired.map((user) => user.userId)).toEqual(['42'])
  })

  it('hides a denied request until Hermes forgets it', async () => {
    const store = memory()
    const fake = new Fake()
    fake.replies.set('GET /api/pairing', { pending: [request], approved: [] })
    const apps = new MessagingApps(fake.call, store)
    await apps.refreshPairing()
    apps.deny(apps.requests[0])
    expect(apps.requests).toEqual([])
    // Hermes has no deny: the request stays listed there, and stays hidden here.
    const again = new MessagingApps(fake.call, store)
    await again.refreshPairing()
    expect(again.requests).toEqual([])
    // Once Hermes drops it, a new request with the same ID would show.
    fake.replies.set('GET /api/pairing', { pending: [], approved: [] })
    await again.refreshPairing()
    fake.replies.set('GET /api/pairing', { pending: [request], approved: [] })
    await again.refreshPairing()
    expect(again.requests).toHaveLength(1)
  })

  it('says when Test finds nobody can reach it', async () => {
    const fake = new Fake()
    fake.replies.set('POST /api/messaging/platforms/telegram/test', {
      ok: true,
      state: 'connected',
      message: 'Telegram is connected, but no users are authorized yet.',
      auth_posture: 'deny_all'
    })
    const apps = new MessagingApps(fake.call, memory())
    await apps.test({ ...platform('connected'), id: 'telegram', name: 'Telegram' })
    expect(apps.checks.get('telegram')).toEqual({ kind: 'warning', text: 'Telegram is connected, but no users are authorized yet.' })
  })

  it('never shows a token that failed', async () => {
    const fake = new Fake()
    fake.failures.set('PUT /api/messaging/platforms/telegram', new GatewayHTTPFailure(400, 'Bad token 123:SECRET', { detail: 'Bad token 123:SECRET' }))
    const apps = new MessagingApps(fake.call, memory())
    expect(await apps.connectTelegram('123:SECRET', ['42'])).toBeNull()
    expect(apps.problem).not.toContain('123:SECRET')
    expect(fake.sent[0].body).toEqual({ enabled: true, env: { TELEGRAM_BOT_TOKEN: '123:SECRET', TELEGRAM_ALLOWED_USERS: '42' } })
  })

  it('reads Telegram user IDs as typed', () => {
    expect(telegramIds('42, 43 abc  44')).toEqual(['42', '43', '44'])
    expect(telegramIds('')).toEqual([])
  })
})

describe('connecting without a restart', () => {
  it('asks for a restart only when Hermes says so', () => {
    // An older Hermes answers nothing about a live start.
    expect(savedRestart({ ok: true })).toEqual({ kind: 'needsRestart', reason: null })
    expect(savedRestart({ ok: true, hot_served: false, live: { applied: false } })).toEqual({ kind: 'needsRestart', reason: null })
    expect(savedRestart({ ok: true, live: { applied: false, state: 'unavailable', detail: 'No adapter\nTraceback' } })).toEqual({ kind: 'needsRestart', reason: 'No adapter' })
    expect(savedRestart({ ok: true, live: { applied: true, state: 'connected' } })).toEqual({ kind: 'applied' })
    expect(savedRestart({ ok: true, live: { applied: true, state: 'connecting' } })).toEqual({ kind: 'connecting' })
    expect(savedRestart({ ok: true, hot_served: true })).toEqual({ kind: 'connecting' })
  })

  it('still restarts Hermes after onboarding', () => {
    expect(appliedRestart({ ok: true, needs_restart: false, restart_started: true })).toEqual({ kind: 'restarting' })
    // Bots were answering, so Hermes wouldn't restart.
    const busy = { ok: true, needs_restart: true, restart_started: false, restart_busy: true, restart_error: '2 sessions are running.\nUse interrupt=true.' }
    expect(appliedRestart(busy)).toEqual({ kind: 'needsRestart', reason: '2 sessions are running.' })
  })

  it('shows Connecting… until Hermes says it’s up', async () => {
    const fake = new Fake()
    fake.replies.set('PUT /api/messaging/platforms/telegram', { ok: true, hot_served: true, live: { applied: true, state: 'connecting' } })
    // Before the adapter reports, a running Hermes lists it as waiting for a restart.
    fake.replies.set('GET /api/messaging/platforms', telegram('pending_restart'))
    const apps = new MessagingApps(fake.call, memory())
    expect(await apps.connectTelegram('123:SECRET', ['42'])).toEqual({ kind: 'connecting' })
    expect(apps.status(apps.platform('telegram')!)).toEqual({ kind: 'starting', detail: 'Connecting…' })
    // `platforms.changed`: the adapter connected.
    fake.replies.set('GET /api/messaging/platforms', telegram('connected'))
    apps.eventArrived('platforms.changed')
    await until(() => apps.status(apps.platform('telegram')!).kind === 'connected')
    expect(apps.startingLive.size).toBe(0)
  })

  it('says Hermes’s reason when a live start fails', async () => {
    const fake = new Fake()
    fake.replies.set('PUT /api/messaging/platforms/telegram', { ok: true, live: { applied: true } })
    fake.replies.set('GET /api/messaging/platforms', telegram(null))
    const apps = new MessagingApps(fake.call, memory())
    await apps.connectTelegram('123:SECRET', ['42'])
    expect([...apps.startingLive]).toEqual(['telegram'])
    fake.replies.set('GET /api/messaging/platforms', telegram('fatal', 'Unauthorized: bot token rejected'))
    await apps.refresh()
    expect(apps.status(apps.platform('telegram')!)).toEqual({ kind: 'failing', detail: 'Unauthorized: bot token rejected' })
  })

  it('waits for a restart when Hermes can’t start it live', async () => {
    const fake = new Fake()
    fake.replies.set('PUT /api/messaging/platforms/telegram', { ok: true })
    fake.replies.set('GET /api/messaging/platforms', telegram('pending_restart'))
    const apps = new MessagingApps(fake.call, memory())
    expect(await apps.connectTelegram('123:SECRET', ['42'])).toEqual({ kind: 'needsRestart', reason: null })
    expect(apps.startingLive.size).toBe(0)
    expect(apps.status(apps.platform('telegram')!)).toEqual({ kind: 'starting', detail: 'Starts when Hermes restarts.' })
  })

  it('lists catalog apps and installs one', async () => {
    const fake = new Fake()
    fake.replies.set('GET /api/messaging/platforms', {
      ...telegram('connected'),
      available: [
        { name: 'feishu', title: 'Feishu / Lark', badge: 'official', summary: 'Chat in Feishu.', disclosure: '', blocked: '', blocked_reason: '', install_command: 'hermes plugins install feishu' },
        { name: 'weixin', title: 'Weixin', badge: 'official', summary: '', disclosure: '', blocked: 'lazy_installs_off', blocked_reason: 'Installs are off.', install_command: '' }
      ]
    })
    fake.replies.set('POST /api/messaging/catalog/feishu/install', { ok: true, plugin_name: 'feishu', platforms: ['feishu'], warnings: [] })
    const apps = new MessagingApps(fake.call, memory())
    await apps.refresh()
    expect(apps.catalog.map((app) => app.name)).toEqual(['feishu', 'weixin'])
    expect(apps.catalog.map((app) => !app.blockedReason)).toEqual([true, false])
    await apps.install(apps.catalog[0])
    expect(apps.problem).toBeNull()
    expect(apps.installing).toBeNull()
    expect(fake.sent.at(-1)?.route).toBe('GET /api/messaging/platforms')
  })

  it('says why Hermes refused a catalog install', async () => {
    const fake = new Fake()
    fake.replies.set('POST /api/messaging/catalog/feishu/install', { ok: false, error: 'Feishu is not a catalog platform this home can add.', install_command: '' })
    const apps = new MessagingApps(fake.call, memory())
    await apps.install({ name: 'feishu', title: 'Feishu', summary: null, disclosure: null, blockedReason: null })
    expect(apps.problem).toBe('Couldn’t add Feishu: Feishu is not a catalog platform this home can add.')
  })
})

describe('Telegram and WhatsApp setup', () => {
  it('waits for the bot, then connects with the IDs you gave', async () => {
    const fake = new Fake()
    fake.replies.set('POST /api/messaging/telegram/onboarding/start', { pairing_id: 'p1', deep_link: 'https://t.me/newbot/x', qr_payload: 'https://t.me/newbot/x', expires_at: '2099-01-01T00:00:00Z' })
    fake.replies.set('GET /api/messaging/telegram/onboarding/p1', { status: 'waiting', expires_at: 'x' })
    fake.replies.set('POST /api/messaging/telegram/onboarding/p1/apply', { ok: true, restart_started: true })
    const setup = new MessagingSetup('telegram', 'bot', fake.call, async () => undefined, 1)
    await setup.start()
    expect(setup.step).toEqual({ kind: 'waiting', code: 'https://t.me/newbot/x', link: 'https://t.me/newbot/x' })
    fake.replies.set('GET /api/messaging/telegram/onboarding/p1', { status: 'ready', bot_username: 'hermes_bot', owner_user_id: '42' })
    await until(() => setup.step.kind === 'linked')
    expect(setup.step).toEqual({ kind: 'linked', name: '@hermes_bot', ownerId: '42' })
    await setup.connect(['42'])
    expect(setup.step).toEqual({ kind: 'done', outcome: { kind: 'restarting' } })
    expect(fake.sent.findLast((call) => call.route === 'POST /api/messaging/telegram/onboarding/p1/apply')?.body).toEqual({ allowed_user_ids: ['42'] })
  })

  it('says why WhatsApp stopped', async () => {
    const fake = new Fake()
    fake.replies.set('POST /api/messaging/whatsapp/onboarding/start', { pairing_id: 'w1', status: 'waiting', qr_payload: 'code-1' })
    fake.replies.set('GET /api/messaging/whatsapp/onboarding/w1', { status: 'error', error: 'Session refused.' })
    const setup = new MessagingSetup('whatsapp', 'self-chat', fake.call, async () => undefined, 1)
    await setup.start()
    expect(fake.sent[0].body).toEqual({ mode: 'self-chat' })
    await until(() => setup.step.kind === 'failed')
    expect(setup.step).toEqual({ kind: 'failed', message: 'Session refused.' })
  })

  it('drops the setup on Hermes’s side when cancelled before it’s saved', async () => {
    const fake = new Fake()
    fake.replies.set('POST /api/messaging/telegram/onboarding/start', { pairing_id: 'p1', deep_link: 'https://t.me/newbot/x' })
    fake.replies.set('GET /api/messaging/telegram/onboarding/p1', { status: 'waiting' })
    fake.replies.set('DELETE /api/messaging/telegram/onboarding/p1', { ok: true })
    const setup = new MessagingSetup('telegram', 'bot', fake.call, async () => undefined, 60_000)
    await setup.start()
    setup.cancel()
    expect(fake.sent.at(-1)?.route).toBe('DELETE /api/messaging/telegram/onboarding/p1')
  })
})

describe('the demo’s messaging apps', () => {
  it('has Discord on, Slack off, Feishu to add and someone waiting', async () => {
    const fake = new DemoMessaging()
    const apps = new MessagingApps(async (method, path, body) => fake.answer(method, path, body), memory())
    await apps.refresh()
    await apps.refreshPairing()
    expect(platformStatus(apps.platform('discord')!)).toEqual({ kind: 'connected' })
    expect(platformStatus(apps.platform('slack')!)).toEqual({ kind: 'off' })
    expect(apps.notSetUp.some((row) => row.id === 'telegram')).toBe(true)
    expect(apps.catalog.map((app) => app.name)).toEqual(['feishu'])
    expect(apps.requests.map((row) => row.platform)).toEqual(['discord'])
  })

  it('connects Telegram live', async () => {
    const fake = new DemoMessaging()
    const apps = new MessagingApps(async (method, path, body) => fake.answer(method, path, body), memory())
    await apps.refresh()
    expect(await apps.connectTelegram('123:DEMO', ['42'])).toEqual({ kind: 'connecting' })
    expect(apps.status(apps.platform('telegram')!)).toEqual({ kind: 'starting', detail: 'Connecting…' })
  })
})
