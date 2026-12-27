/**
 * A gateway with one Bot, for the phone's tests: it takes a username and password as Hermes does,
 * and answers one message with a recorded turn that asks before it runs a command.
 */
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
      default:
        return json({ detail: 'Not Found' }, 404)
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
        case 'prompt.submit':
          reply(answerTo(method))
          return events.slice(1, asking + 1).forEach(tell)
        case 'approval.respond':
          reply(answerTo(method))
          return events.slice(asking + 1).forEach(tell)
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
