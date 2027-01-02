import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AddGatewayRequest, AppInfo, BrowserSignInFinish, PasswordSignInRequest, SharedSettings } from '../shared/api.js'
import { artifactFrameHTML, artifactFramePath, artifactFramePolicy } from '../shared/artifactFrame.js'
import { renderedFrameHTML, renderedFramePath, renderedFramePolicy } from '../shared/renderedFrame.js'
import { widgetFrameHTML, widgetFramePath, widgetFramePolicy } from '../shared/widgetFrame.js'
import { type AddCloudMachine, addCloudMachine } from './cloud.js'
import { config } from './config.js'
import { carriesSecret, isDesktop } from './desktop.js'
import { GatewayError, GatewaySession } from './gateway.js'
import { accountOf, addGateway, removeGateway, renameGateway, saveShared, summaryOf } from './gateways.js'
import { removeKey, saveKey, savedKeys, score, syncKeys } from './scoring.js'
import { contentSecurityPolicy, gatewayPathAllowed, refusal } from './security.js'
import { CodecError, StateLocked, type StateStore } from './state.js'
import { xPicture, xPost } from './xPosts.js'

/** Headers that never pass between the page and a gateway in either direction. */
// Hop-by-hop headers too: Node's fetch refuses `transfer-encoding`, `keep-alive`, `upgrade` and `expect`.
const DROPPED_REQUEST_HEADERS = [
  'cookie',
  'origin',
  'referer',
  'host',
  'authorization',
  // Node's fetch asks for what it can unpack itself, which isn't always what the browser can.
  'accept-encoding',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'expect',
  'te',
  'trailer',
  'proxy-authorization',
  'proxy-connection'
]
const PASSED_RESPONSE_HEADERS = ['content-type', 'content-length', 'content-disposition', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified']

export function createApp(store: StateStore) {
  const sessions = new Map<string, GatewaySession>()
  const session = (id: string) => {
    let found = sessions.get(id)
    if (!found) sessions.set(id, (found = new GatewaySession(store, id, session)))
    return found
  }

  const app = new Hono()

  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    // A route with rules of its own keeps them: the widget frame (`widgetFramePolicy`).
    if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', contentSecurityPolicy)
  })

  // In the Mac app, only the app's own window, which carries this launch's secret (server/desktop.ts).
  if (isDesktop) app.use('*', async (c, next) => (carriesSecret(c.req.header('cookie')) ? next() : c.text('Usual Bot answers only its own window.', 403)))

  app.use('/api/*', async (c, next) => {
    const reason = refusal({ host: c.req.header('host'), origin: c.req.header('origin'), secFetchSite: c.req.header('sec-fetch-site') })
    if (reason) return c.json({ error: 'refused', message: reason }, 403)
    await next()
    // After: the proxy's own Response would drop a header set before it.
    // A post's picture never changes, so the browser may keep it.
    if (c.req.path !== '/api/x/pictures' || !c.res.ok) c.res.headers.set('Cache-Control', 'no-store')
  })

  app.onError((error, c) => {
    if (error instanceof GatewayError) return c.json({ error: error.code, message: error.message }, error.status as ContentfulStatusCode)
    // The Mac app's Keychain (server/state.ts): the page shows what to do (SavedSignInLocked).
    if (error instanceof StateLocked) return c.json({ error: 'locked', message: error.message }, 423)
    if (error instanceof CodecError)
      return c.json({ error: 'keychain', message: error.reason === 'denied' ? 'macOS didn’t let Usual Bot use its key in your Keychain, so this can’t be saved. Quit Usual Bot and open it again to be asked again.' : error.message }, 503)
    console.error('[usual-bot-web]', error instanceof Error ? error.message : error)
    return c.json({ error: 'internal', message: 'Something went wrong in Usual Bot. Try again; if it keeps happening, quit it and open it again.' }, 500)
  })

  // The document an inline widget runs in, sandboxed by the page (shared/widgetFrame.ts).
  app.get(widgetFramePath, (c) => {
    c.header('Content-Security-Policy', widgetFramePolicy)
    return c.html(widgetFrameHTML)
  })

  // The document an artifact runs in, with the sites you let it load from (shared/artifactFrame.ts).
  app.get(artifactFramePath, (c) => {
    c.header('Content-Security-Policy', artifactFramePolicy((c.req.query('sites') ?? '').split(',')))
    return c.html(artifactFrameHTML)
  })

  // The document a reply's diagram is drawn in, sandboxed by the page (shared/renderedFrame.ts).
  app.get(renderedFramePath, (c) => {
    c.header('Content-Security-Policy', renderedFramePolicy)
    return c.html(renderedFrameHTML)
  })

  app.get('/api/app', async (c) => {
    const locked = await store.locked()
    const info: AppInfo = {
      build: config.build,
      demo: config.demo,
      gateways: locked ? [] : (await store.read()).gateways.map(summaryOf)
    }
    if (locked) info.locked = locked
    return c.json(info)
  })

  // The Mac app, after saved sign-ins that couldn't be opened: sign in again, keeping the old file.
  app.post('/api/saved-sign-ins/start-over', async (c) => {
    if (!(await store.locked())) return c.json({ error: 'not_locked', message: 'The saved sign-ins are open already.' }, 409)
    await store.startOver()
    return c.json({ ok: true })
  })

  app.post('/api/gateways', async (c) => c.json(await addGateway(store, await c.req.json<AddGatewayRequest>())))

  app.patch('/api/gateways/:id', async (c) => {
    const { name } = await c.req.json<{ name?: string }>()
    return c.json(await renameGateway(store, c.req.param('id'), name))
  })

  app.delete('/api/gateways/:id', async (c) => {
    await removeGateway(store, c.req.param('id'))
    sessions.delete(c.req.param('id'))
    return c.body(null, 204)
  })

  // A Hermes Cloud machine the gateway `:id` lists, added signed in with a pass from it (server/cloud.ts).
  app.post('/api/gateways/:id/cloud-machines', async (c) => {
    const body = await c.req.json<Partial<AddCloudMachine>>().catch(() => null)
    if (!body || typeof body.machine !== 'string' || typeof body.account !== 'string') {
      return c.json({ error: 'bad_machine', message: 'That machine can’t be added. Reload the list and try again.' }, 400)
    }
    const home = session(c.req.param('id'))
    await home.saved()
    const added = await addCloudMachine(store, home, { machine: body.machine, account: body.account, name: typeof body.name === 'string' ? body.name : '' })
    return c.json(summaryOf(added))
  })

  app.get('/api/gateways/:id/providers', async (c) => c.json(await session(c.req.param('id')).providers()))

  app.post('/api/gateways/:id/sign-in', async (c) => {
    const body = await c.req.json<PasswordSignInRequest>()
    const id = c.req.param('id')
    await session(id).signInWithPassword(body.provider || 'basic', body.username, body.password)
    return c.json(summaryOf(await session(id).saved()))
  })

  app.post('/api/gateways/:id/sign-in/browser', async (c) => {
    const { provider } = await c.req.json<{ provider: string }>()
    return c.json({ url: await session(c.req.param('id')).startBrowserSignIn(provider) })
  })

  app.post('/api/gateways/:id/sign-in/finish', async (c) => {
    const { url } = await c.req.json<BrowserSignInFinish>()
    const id = c.req.param('id')
    await session(id).finishBrowserSignIn(url)
    return c.json(summaryOf(await session(id).saved()))
  })

  app.post('/api/gateways/:id/sign-out', async (c) => {
    await session(c.req.param('id')).signOut()
    return c.body(null, 204)
  })

  app.get('/api/gateways/:id/shared', async (c) => c.json((await session(c.req.param('id')).saved()).shared ?? {}))

  app.put('/api/gateways/:id/shared', async (c) => {
    const body = await c.req.json<SharedSettings>().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 256_000) {
      return c.json({ error: 'bad_settings', message: 'Those settings aren’t in a form Usual Bot keeps. Try again.' }, 400)
    }
    await saveShared(store, c.req.param('id'), body)
    return c.body(null, 204)
  })

  // Who the gateway says you're signed in as, for Settings › Connection. Its /api/auth/ routes
  // never pass through the relay, so this one answer is read here. Empty when it doesn't say.
  app.get('/api/gateways/:id/account', async (c) => c.json(await accountOf(session(c.req.param('id')))))

  // A post on X a reply links to, and its pictures (server/xPosts.ts).
  app.get('/api/x/posts/:id', (c) => xPost(c))
  app.get('/api/x/pictures', (c) => xPicture(c))

  // Scoring a long reply's sentences, with the person's own key (server/scoring.ts).
  app.get('/api/scoring', async (c) => c.json(await savedKeys(store)))
  app.put('/api/scoring/:service/key', async (c) => {
    const body = await c.req.json<{ key?: unknown }>().catch(() => null)
    return c.json(await saveKey(store, c.req.param('service'), body?.key))
  })
  app.delete('/api/scoring/:service/key', async (c) => c.json(await removeKey(store, c.req.param('service'))))
  // The same keys on all your devices, through the gateway: here, so the page never holds one.
  app.post('/api/gateways/:id/scoring-keys/sync', async (c) => {
    const body = await c.req.json<{ joining?: unknown }>().catch(() => null)
    return c.json(await syncKeys(store, session(c.req.param('id')), body?.joining === true))
  })
  app.post('/api/scoring/:service', async (c) => c.json(await score(store, c.req.param('service'), await c.req.json().catch(() => null))))

  // The gateway's own HTTP API, with the sign-in attached. Only /api/ paths, never its sign-in.
  app.all('/api/gateways/:id/http/*', async (c) => proxy(c, session(c.req.param('id'))))

  return { app, session }
}

async function proxy(c: Context, gateway: GatewaySession) {
  const url = new URL(c.req.url)
  const prefix = `/api/gateways/${c.req.param('id')}/http`
  const path = url.pathname.slice(prefix.length) || '/'
  if (!gatewayPathAllowed(path)) {
    return c.json({ error: 'refused', message: 'Only the gateway’s API passes through here.' }, 403)
  }
  const headers = new Headers(c.req.raw.headers)
  for (const name of DROPPED_REQUEST_HEADERS) headers.delete(name)
  for (const name of [...headers.keys()]) if (name.startsWith('sec-') || name.startsWith('x-forwarded')) headers.delete(name)
  const method = c.req.method
  const hasBody = method !== 'GET' && method !== 'HEAD'
  // Small bodies are read so a 401 can be retried with a renewed sign-in; uploads stream.
  const length = Number(c.req.header('content-length') ?? 'NaN')
  const body = !hasBody ? undefined : length <= 1_000_000 ? await c.req.arrayBuffer() : (c.req.raw.body ?? undefined)
  const response = await gateway.fetch(path + url.search, { method, headers, body, signal: c.req.raw.signal })
  const out = new Headers()
  for (const name of PASSED_RESPONSE_HEADERS) {
    const value = response.headers.get(name)
    if (value) out.set(name, value)
  }
  // Node's fetch has unpacked a compressed answer, and its length is still the packed one: sent with it, the answer is cut off.
  if (response.headers.has('content-encoding')) out.delete('content-length')
  return new Response(response.body, { status: response.status, headers: out })
}

