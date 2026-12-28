/**
 * `/versions`: what each iPhone install gets, who's on what, and Stop. It can only choose between
 * versions the publisher's Mac has signed (`published.back`), so whoever gets in here can't put code on
 * a phone.
 */
import { isLetIn } from './access.js'
import { totals } from './counts.js'
import { everyInstall } from './installs.js'
import { versionsHTML } from './page.js'
import { allStops, stop } from './stops.js'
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
  const page = async (problem = null) => {
    const app = url.searchParams.get('app') === 'mac' ? 'mac' : 'iphone'
    const length = url.searchParams.get('days') === '30' ? 30 : 14
    const [installs, stops, { days, rows }] = await Promise.all([everyInstall(env, url), allStops(env), totals(env, length, now)])
    return versionsHTML({ app, installs, stops, days, rows: rows.filter((row) => row.app === app), when: clock(request.cf?.timezone), problem })
  }

  if (url.pathname === '/versions/stop') {
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } })
    // Signed in or not, another site can't press it.
    if (request.headers.get('origin') !== url.origin) return new Response('Not from here', { status: 403 })
    const id = (await request.formData()).get('id')
    const installs = await everyInstall(env, url)
    if (!installs.some(({ newest }) => newest.id === id)) return new Response(await page('That version isn’t the newest any more, so there was nothing to stop.'), { status: 409, headers: safe })
    await stop(env, id)
    return new Response(null, { status: 303, headers: { location: '/versions' } })
  }
  if (url.pathname !== '/versions' || request.method !== 'GET') return new Response('Not found', { status: 404 })
  return new Response(await page(), { headers: safe })
}
