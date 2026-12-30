/**
 * `/versions`: what each app gets, who's on what, and Stop. It can only choose between versions already
 * signed on the publisher's Mac, so whoever gets in here can't put code on a phone or a Mac.
 */
import { isLetIn } from './access.js'
import { apps } from './apps.js'
import { totals } from './counts.js'
import { versionsHTML } from './page.js'
import { allStops, offerAgain, stop } from './stops.js'
import { clock } from './words.js'

const safe = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff'
}

export async function versionsPage(request, env, letIn = isLetIn, now = Date.now()) {
  if (!(await letIn(request, env))) return new Response('Not found', { status: 404 })
  const url = new URL(request.url)
  const page = async (name, problem = null) => {
    const length = url.searchParams.get('days') === '30' ? 30 : 14
    const stops = await allStops(env)
    const [installs, { days, rows }] = await Promise.all([apps[name].everyInstall(env, url, stops), totals(env, name, length, now)])
    return versionsHTML({ name, installs, stops, days, rows, when: clock(request.cf?.timezone), problem })
  }

  if (url.pathname === '/versions/stop' || url.pathname === '/versions/offer') {
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } })
    // Signed in or not, another site can't press it.
    if (request.headers.get('origin') !== url.origin) return new Response('Not from here', { status: 403 })
    const form = await request.formData()
    const id = form.get('id')
    const name = named(form.get('app'))
    const isStop = url.pathname === '/versions/stop'
    if (!isStop && !apps[name].canOfferAgain) return new Response('Not found', { status: 404 })
    const installs = await apps[name].everyInstall(env, url, await allStops(env))
    if (!installs.some(({ newest, beta }) => newest?.id === id || beta?.newest.id === id)) return new Response(await page(name, `That version isn’t the newest any more, so there was nothing to ${isStop ? 'stop' : 'offer again'}.`), { status: 409, headers: safe })
    await (isStop ? stop : offerAgain)(env, id)
    return new Response(null, { status: 303, headers: { location: `/versions?app=${name}` } })
  }
  if (url.pathname !== '/versions' || request.method !== 'GET') return new Response('Not found', { status: 404 })
  return new Response(await page(named(url.searchParams.get('app'))), { headers: safe })
}

const named = (app) => (app === 'mac' ? 'mac' : 'iphone')
