/**
 * Port of HermesKit/Messaging/DemoMessaging.swift: the demo's messaging apps, answering Hermes's
 * messaging and pairing routes without a gateway. Discord connected, Slack off, Telegram and
 * WhatsApp ready to connect, Feishu in the catalog, and one person on Discord waiting. Telegram
 * connects live, as on Hermes 1.0: Connecting…, then connected when `changed` (the demo's
 * `platforms.changed`) fires.
 */
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, str } from '@/gateway/json'

type Row = Record<string, unknown>

function platform(id: string, name: string, enabled: boolean, configured: boolean, state: string): Row {
  return { id, name, enabled, configured, gateway_running: true, state }
}

export class DemoMessaging {
  /** Rereads the list, as `platforms.changed` does. */
  changed: (() => void) | null = null

  private platforms: Record<string, Row> = {
    telegram: platform('telegram', 'Telegram', false, false, 'disabled'),
    discord: platform('discord', 'Discord', true, true, 'connected'),
    whatsapp: platform('whatsapp', 'WhatsApp', false, false, 'disabled'),
    slack: platform('slack', 'Slack', false, true, 'disabled'),
    signal: platform('signal', 'Signal', false, false, 'disabled'),
    email: platform('email', 'Email', false, false, 'disabled')
  }
  private order = ['telegram', 'discord', 'whatsapp', 'slack', 'signal', 'email']
  private catalog: Row[] = [
    {
      name: 'feishu',
      title: 'Feishu / Lark',
      badge: 'official',
      summary: 'Chat with Hermes in Feishu or Lark.',
      disclosure: '',
      blocked: '',
      blocked_reason: '',
      install_command: ''
    }
  ]
  private pending: Row[] = [{ platform: 'discord', request_id: 'demo-request', user_id: '482913377', user_name: 'Mira Jansen', age_minutes: 6 }]
  private approved: Row[] = [{ platform: 'discord', user_id: '100200300', user_name: 'You', approved_at: 1_764_000_000 }]
  /** Polls each setup has had: the other side answers after a few. */
  private polls: Record<string, number> = {}

  answer(method: string, path: string, body: unknown): unknown {
    const route = path.split('?')[0]
    const key = `${method} ${route}`
    switch (key) {
      case 'GET /api/messaging/platforms':
        return { platforms: this.order.flatMap((id) => (this.platforms[id] ? [this.platforms[id]] : [])), available: this.catalog }
      case 'GET /api/pairing':
        return { pending: this.pending, approved: this.approved }
      case 'POST /api/pairing/approve': {
        const id = str(field(body, 'request_id'))
        const request = this.pending.find((row) => row.request_id === id)
        if (!request) throw new GatewayHTTPFailure(404, 'Pairing request or code not found or expired.', { detail: 'Pairing request or code not found or expired.' })
        this.pending = this.pending.filter((row) => row.request_id !== id)
        this.approved = [...this.approved, { platform: request.platform ?? 'discord', user_id: request.user_id ?? '', user_name: request.user_name ?? '' }]
        return { ok: true }
      }
      case 'POST /api/pairing/revoke':
        this.approved = this.approved.filter((row) => !(row.user_id === field(body, 'user_id') && row.platform === field(body, 'platform')))
        return { ok: true }
      case 'PUT /api/messaging/platforms/telegram':
        this.connect('telegram')
        return { ok: true, hot_served: true, live: { applied: true, state: 'connecting' } }
      case 'POST /api/messaging/catalog/feishu/install':
        this.catalog = []
        this.platforms.feishu = platform('feishu', 'Feishu / Lark', true, false, 'not_configured')
        this.order = [...this.order, 'feishu']
        return { ok: true, plugin_name: 'feishu', platforms: ['feishu'], warnings: [] }
      case 'POST /api/messaging/telegram/onboarding/start':
        this.polls.telegram = 0
        return { pairing_id: 'demo-telegram', deep_link: 'https://t.me/newbot', qr_payload: 'https://t.me/newbot', expires_at: '2099-01-01T00:00:00Z' }
      case 'GET /api/messaging/telegram/onboarding/demo-telegram':
        this.polls.telegram = (this.polls.telegram ?? 0) + 1
        return this.polls.telegram < 2 ? { status: 'waiting' } : { status: 'ready', bot_username: 'demo_hermes_bot', owner_user_id: '100200300' }
      case 'POST /api/messaging/whatsapp/onboarding/start':
        this.polls.whatsapp = 0
        return { pairing_id: 'demo-whatsapp', status: 'waiting', qr_payload: 'usual-bot-demo-whatsapp' }
      case 'GET /api/messaging/whatsapp/onboarding/demo-whatsapp':
        this.polls.whatsapp = (this.polls.whatsapp ?? 0) + 1
        return this.polls.whatsapp < 3
          ? { status: 'waiting', qr_payload: 'usual-bot-demo-whatsapp' }
          : { status: 'connected', account_name: 'Work phone', account_phone: '+31 6 1234 5678' }
      case 'POST /api/messaging/telegram/onboarding/demo-telegram/apply':
        this.connect('telegram')
        return { ok: true, restart_started: true }
      case 'POST /api/messaging/whatsapp/onboarding/demo-whatsapp/apply':
        this.connect('whatsapp')
        return { ok: true, restart_started: true }
    }
    if (method === 'DELETE') return { ok: true }
    if (method === 'POST' && route.endsWith('/test')) {
      const id = route.split('/').slice(-2, -1)[0] ?? ''
      const name = str(this.platforms[id]?.name) ?? id
      if (this.platforms[id]?.state === 'connected') return { ok: true, state: 'connected', message: 'Connected. 1 user paired.', auth_posture: 'pairing' }
      return { ok: false, state: 'disabled', message: `${name} is disabled. Enable it, then restart the gateway.` }
    }
    throw new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' })
  }

  /** Connecting, then connected a moment later, as Hermes's own start goes. */
  private connect(id: string) {
    const name = str(this.platforms[id]?.name)
    if (!name) return
    this.platforms[id] = platform(id, name, true, true, 'connecting')
    setTimeout(() => {
      this.platforms[id] = platform(id, name, true, true, 'connected')
      this.changed?.()
    }, 2000)
  }
}
