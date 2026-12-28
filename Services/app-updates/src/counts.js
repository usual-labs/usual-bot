/**
 * `POST /count`: what an app sends once a day when its person turned on Share Anonymous Usage
 * (Web/shared/usage.ts is the whole of it). It only ever becomes totals: one number for each day,
 * app and version, for the charts on `/versions`, and one for each day, app and feature, which goes on
 * to PostHog (features.js). The address a request came from slows down whoever sends too many, and
 * isn't kept or passed on. Nothing here is logged.
 */
import { features } from '../../../Web/shared/usage.ts'
import { addFeatures } from './features.js'
import { everyInstall, everyVersion } from './installs.js'

const mostBytes = 4000
const dayMs = 86_400_000
const dayOf = (at) => new Date(at).toISOString().slice(0, 10)

export async function count(request, env, now = Date.now()) {
  if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } })
  const { success } = await env.COUNTS.limit({ key: request.headers.get('cf-connecting-ip') ?? '' })
  if (!success) return new Response('Too many', { status: 429 })
  const text = await request.text()
  const said = text.length <= mostBytes ? parsed(text, now) : null
  if (!said) return new Response('This address is for the Usual Bot app.', { status: 400 })

  const { app, version, was, failed, days } = said
  const known = app === 'iphone' ? new Set(everyVersion(await everyInstall(env, new URL(request.url))).map(({ id }) => id)).add('installed') : null
  /** A name the page can show. Anything else counts, and its words aren't kept. */
  const named = (name) => ((known ? known.has(name) : /^\d{1,3}(\.\d{1,3}){2}$/.test(name)) ? name : 'other')
  const add = (name, apps, failures) =>
    env.DB.prepare(
      'INSERT INTO counts (day, app, version, apps, failed) VALUES (?1, ?2, ?3, max(0, ?4), ?5) ON CONFLICT (day, app, version) DO UPDATE SET apps = max(0, apps + ?4), failed = failed + ?5'
    ).bind(dayOf(now), app, named(name), apps, failures)
  const changes = [...(version ? [add(version, 1, 0)] : []), ...(version && was ? [add(was, -1, 0)] : []), ...(failed ? [add(failed, 0, 1)] : []), ...addFeatures(env, app, days)]
  if (changes.length > 0) await env.DB.batch(changes)
  return new Response(null, { status: 204 })
}

/** What an app said, or `null` when it isn't what one would. */
function parsed(text, now) {
  try {
    const { app, version, was, failed, days = [] } = JSON.parse(text)
    if (app !== 'iphone' && app !== 'mac') return null
    if (![version, was, failed].every((name) => name === undefined || (typeof name === 'string' && name.length <= 64))) return null
    if (!Array.isArray(days) || days.length > 7) return null
    const isOver = ({ day, features: names }) => /^\d{4}-\d\d-\d\d$/.test(day) && day >= dayOf(now - 31 * dayMs) && day < dayOf(now) && Array.isArray(names)
    if (!days.every(isOver)) return null
    return { app, version, was, failed, days: days.map(({ day, features: names }) => ({ day, names: [...new Set(names)].filter((name) => Object.hasOwn(features, name)) })) }
  } catch {
    return null
  }
}

/** The totals of the last `length` days, today included, oldest first. */
export async function totals(env, length, now = Date.now()) {
  const days = Array.from({ length }, (_, index) => dayOf(now - (length - 1 - index) * dayMs))
  const { results } = await env.DB.prepare('SELECT day, app, version, apps, failed FROM counts WHERE day >= ?1').bind(days[0]).all()
  return { days, rows: results }
}
