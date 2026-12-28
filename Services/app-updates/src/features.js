/**
 * `POST /count`: the features an app used on days that are over, when its person turned on Share
 * Anonymous Usage (Web/shared/usage.ts is the whole of it). They're added up as they come, wait here as
 * totals and go to PostHog a few times a day ([triggers] in wrangler.toml). So PostHog gets "27 December,
 * iPhone, dictation, 14 apps" and never anything about one app, nor when it was used. There, chart
 * `apps` with "property value sum".
 */
import { features } from '../../../Web/shared/usage.ts'
import { dayOf } from './counts.js'
import { isTooMany } from './limit.js'

const mostBytes = 4000
const oldest = 31 * 86_400_000
/** Stands for "used the app that day", which the features are a share of. */
const anything = 'app'

export async function countFeatures(request, env, now = Date.now()) {
  if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } })
  if (await isTooMany(request, env)) return new Response('Too many', { status: 429 })
  const text = await request.text()
  const said = text.length <= mostBytes ? parsed(text, now) : null
  if (!said) return new Response('This address is for the Usual Bot app.', { status: 400 })
  const add = env.DB.prepare('INSERT INTO waiting (day, app, feature, apps) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, app, feature) DO UPDATE SET apps = apps + 1')
  await env.DB.batch(said.days.flatMap(({ day, names }) => [anything, ...names].map((name) => add.bind(day, said.app, name))))
  return new Response(null, { status: 204 })
}

/** What an app said, or `null` when it isn't what one would. */
function parsed(text, now) {
  try {
    const { app, days } = JSON.parse(text)
    if (app !== 'iphone' && app !== 'mac') return null
    if (!Array.isArray(days) || days.length === 0 || days.length > 7) return null
    const isOver = ({ day, features: names }) => /^\d{4}-\d\d-\d\d$/.test(day) && day >= dayOf(now - oldest) && day < dayOf(now) && Array.isArray(names)
    if (!days.every(isOver)) return null
    return { app, days: days.map(({ day, features: names }) => ({ day, names: [...new Set(names)].filter((name) => Object.hasOwn(features, name)) })) }
  } catch {
    return null
  }
}

export async function sendFeatures(env) {
  if (!env.POSTHOG_KEY) return
  const { results: rows } = await env.DB.prepare('SELECT day, app, feature, apps FROM waiting LIMIT 1000').all()
  if (rows.length === 0) return
  const batch = rows.map(({ day, app, feature, apps }) => ({
    event: feature === anything ? 'app_used' : 'feature_used',
    timestamp: `${day}T12:00:00Z`,
    // PostHog wants an ID with every event: a new one each time, and no person made of it.
    properties: { distinct_id: crypto.randomUUID(), $process_person_profile: false, $geoip_disable: true, app, apps, ...(feature !== anything && { feature: features[feature] ?? feature }) }
  }))
  const answer = await fetch(`${env.POSTHOG_HOST}/batch/`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: env.POSTHOG_KEY, batch }) })
  // They stay, and go the next time.
  if (!answer.ok) return console.warn('PostHog refused:', answer.status)
  // Less what went, since more may have come meanwhile.
  await env.DB.batch([
    ...rows.map(({ day, app, feature, apps }) => env.DB.prepare('UPDATE waiting SET apps = apps - ?4 WHERE day = ?1 AND app = ?2 AND feature = ?3').bind(day, app, feature, apps)),
    env.DB.prepare('DELETE FROM waiting WHERE apps <= 0')
  ])
}
