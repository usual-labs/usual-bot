/**
 * A gateway with one Bot, for the phone's tests: it takes a username and password as Hermes does,
 * and answers one message with a recorded turn that asks before it runs a command.
 */
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const recording = readFileSync(path.join(__dirname, '../../Packages/HermesKit/Tests/HermesKitTests/Fixtures/canonical-approval.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
const asked = (method) => recording.find((entry) => entry.dir === 'out' && entry.frame.method === method).frame
const answerTo = (method) => recording.find((entry) => entry.dir === 'in' && entry.frame.id === asked(method).id && !entry.frame.method).frame.result
const events = recording.filter((entry) => entry.dir === 'in' && entry.frame.method === 'event').map((entry) => entry.frame)
const asking = events.findIndex((event) => event.params.type === 'approval.request')

class FakeGateway {
  /** Every call the app made on its live connection. */
  calls = []
  /** Every request, as `METHOD path`. */
  requests = []
  password = 'secret'
  providers = [{ name: 'basic', supports_password: true }]
  state = ''
  isUp = true
  isRevoked = false
  /** Bots besides Scout, by profile. Opening one takes a request, and fails. */
  others = []
  /** A room of its own, by ID, with what was said in it. Its service may be stopped, or refuse what's said. */
  room = null
  roomRuns = true
  roomTakes = true
  /** Scout's routines, as Hermes lists them. */
  jobs = []
  /** Messages of Scout's chat from before the ones it opens with, as Hermes keeps those it has summed up; `null` for a Hermes that can't page them. */
  older = null
  /** Scout has a computer and a browser. */
  hasScreens = false
  /** A Hermes from before a plugin's sockets had tickets of their own. */
  isOlder = false
  /** Who drives the computer, as `display.*` says it. */
  lease = { holder: 'agent', viewer_hash: null, epoch: 1, reason: null }

  /**
   * Whether it turns a socket away. As Hermes's Webapp does: a plugin's takes the plain ticket only from
   * what sends no `Origin`, and the phone always sends one.
   */
  refuses(url, protocols) {
    if (!url.pathname.startsWith('/api/plugins/')) return false
    const own = protocols.includes('hermes-plugin-v1') && protocols.includes('hermes-plugin-ticket.for-usual-bot')
    return this.isOlder ? own || url.searchParams.get('ticket') !== 'ticket' : !own || url.searchParams.has('ticket')
  }

  screen() {
    return { supported: true, installed: true, running: true, geometry: '1440x900', profile_key: 'scout', lease: this.lease }
  }

  /** The answer to a request: `{ status, headers, body }`. */
  http(method, url, headers, body) {
    this.requests.push(`${method} ${url.pathname}`)
    const json = (value, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
    switch (url.pathname) {
      case '/api/auth/providers':
        return json({ providers: this.providers })
      case '/auth/native/authorize':
        this.state = url.searchParams.get('state')
        // Two cookies, as Hermes sends them; the first has a comma in it.
        return { status: 302, headers: { location: '/login', 'set-cookie': ['other=1; Expires=Wed, 01 Jan 2031 00:00:00 GMT; Path=/', 'hermes_session_pkce=verifier; Path=/; HttpOnly'] }, body: '' }
      case '/auth/password-login': {
        if (headers.cookie !== 'hermes_session_pkce=verifier') return json({ detail: `No sign-in started: ${headers.cookie}` }, 400)
        const { username, password } = JSON.parse(body)
        return username === 'me' && password === this.password ? json({ next: `http://127.0.0.1:53682/callback?code=abc&state=${this.state}` }) : json({ detail: 'wrong' }, 401)
      }
      case '/auth/native/token':
        return json({ access_token: 'access', refresh_token: 'refresh', expires_at: 4_000_000_000, provider: 'basic', user_id: 'me' })
      case '/auth/native/refresh':
        return json({ detail: 'revoked' }, 401)
      case '/api/auth/ws-ticket':
        return headers.authorization === 'Bearer access' && !this.isRevoked ? json({ ticket: 'ticket' }) : json({ detail: 'sign in' }, 401)
      case '/api/webapp/socket-ticket':
        if (this.isOlder) return json({ detail: 'Not Found' }, 404)
        return json({ ticket: `for-${url.searchParams.get('socket') === 'plugin' ? url.searchParams.get('plugin') : 'nothing'}` })
      case '/api/plugins/usual-bot/status':
        return this.hasScreens ? json({ available: true }) : json({ detail: 'Not Found' }, 404)
      case '/api/cron/jobs':
        return json(url.searchParams.get('profile') === 'scout' ? this.jobs : [])
      default: {
        const job = this.jobs.find(({ id }) => url.pathname === `/api/cron/jobs/${id}/trigger`)
        if (job) return job.refuses ? json({ detail: job.refuses }, 400) : json(job)
        return json({ detail: 'Not Found' }, 404)
      }
    }
  }

  /** A socket the app opened; `tell` sends it a frame. Returns what takes the app's frames. */
  connect(tell) {
    const ready = events.find((event) => event.params.type === 'gateway.ready')
    tell(ready)
    return (frame) => {
      const { id, method, params } = frame
      if (!method) return
      this.calls.push({ method, params })
      const reply = (result) => tell({ jsonrpc: '2.0', id, result })
      switch (method) {
        case 'client.capabilities':
        case 'gateway.ping':
          return reply({})
        case 'profiles.list': {
          const chat = asked('session.resume').params.session_id
          const bot = (name, id) => ({ name, display_name: name[0].toUpperCase() + name.slice(1), description: '', previous_names: [], ui_meta: {}, ui_meta_revisions: {}, has_avatar: false, canonical_session: { id, resolved_id: id, preview: 'Ready when you are', last_active: 1_700_000_000 } })
          return reply({ profiles: [...this.others.map((name) => bot(name, `chat-${name}`)), bot('scout', chat)] })
        }
        case 'session.resume':
          return params.session_id.startsWith('chat-') ? tell({ jsonrpc: '2.0', id, error: { code: 4000, message: 'no such chat' } }) : reply(answerTo(method))
        case 'session.transcript': {
          if (!this.older) return tell({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method: ${method}` } })
          const all = [...this.older, ...answerTo('session.resume').display_messages].map((row) => ({ row_kind: 'message', ...row }))
          if (params.order === 'oldest') return reply({ session_id: params.session_id, rows: all.slice(0, params.limit), next_cursor: 'more', reset: true })
          const end = params.cursor ? Number(params.cursor) : all.length
          const start = Math.max(end - params.limit, 0)
          return reply({ session_id: params.session_id, rows: all.slice(start, end), next_cursor: start === 0 ? null : String(start), reset: !params.cursor })
        }
        case 'prompt.submit':
          reply(answerTo(method))
          return events.slice(1, asking + 1).forEach(tell)
        case 'approval.respond':
          reply(answerTo(method))
          return events.slice(asking + 1).forEach(tell)
        case 'groups.list':
          return reply({ rooms: this.room ? [{ room_id: this.room.id, name: this.room.name, members: this.room.members, latest_seq: this.room.events.length, updated_at: 1_700_000_000 }] : [] })
        case 'groups.capabilities':
          return reply({ methods: ['groups.send', 'groups.log', 'groups.state'] })
        case 'groups.log':
          return reply({ events: this.room.events.filter(({ seq }) => seq > params.since_seq), has_more: false })
        case 'groups.state':
          return reply({ room: { room_id: this.room.id, members: this.room.members, revision: 1 }, change_events: true, ...(this.roomRuns ? { driver_status: { running: true, member_activity: [], pending_actions: [] } } : {}) })
        case 'groups.send':
          if (!this.roomTakes) return tell({ jsonrpc: '2.0', id, error: { code: 4000, message: 'the room is full' } })
          // Hermes files what you say under this name.
          this.room.events.push({ seq: this.room.events.length + 1, event_id: `user:${createHash('sha256').update(params.event_id).digest('hex')}`, kind: 'message.user', actor: { kind: 'user', id: 'me' }, payload: params.payload, created_at: 1_700_000_000 })
          return reply({ ok: true })
        case 'reload.mcp':
          return reply({ status: 'reloaded' })
        case 'display.status':
          if (this.hasScreens) return reply(this.screen())
          return tell({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method: ${method}` } })
        case 'display.observe':
          return reply({ ...this.screen(), ticket: 'watch', viewer_id: 'phone', path: '/api/display/ws' })
        case 'display.lease.acquire':
          this.lease = { holder: 'human', viewer_hash: createHash('sha256').update(params.viewer_id).digest('hex').slice(0, 12), epoch: this.lease.epoch + 1, reason: null }
          return reply({ lease: this.lease })
        case 'display.lease.release':
          this.lease = { holder: 'agent', viewer_hash: null, epoch: this.lease.epoch + 1, reason: null }
          return reply({ lease: this.lease })
        default:
          return tell({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method: ${method}` } })
      }
    }
  }

  called(method) {
    return this.calls.filter((call) => call.method === method)
  }
}

exports.FakeGateway = FakeGateway
/** What the app sent and the gateway took when this was recorded. */
exports.recorded = (method) => asked(method).params
