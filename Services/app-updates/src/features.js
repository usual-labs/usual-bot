/**
 * Features on their way to PostHog. They wait here as totals and go a few times a day ([triggers] in
 * wrangler.toml), so PostHog gets "27 December, iPhone, dictation, 14 apps" and never anything about one
 * app, nor when it was used. There, chart `apps` with "property value sum".
 */
import { features } from '../../../Web/shared/usage.ts'

/** Stands for "used the app that day", which the features are a share of. */
const anything = 'app'

export function addFeatures(env, app, days) {
  return days.flatMap(({ day, names }) =>
    [anything, ...names].map((feature) =>
      env.DB.prepare('INSERT INTO waiting (day, app, feature, apps) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, app, feature) DO UPDATE SET apps = apps + 1').bind(day, app, feature)
    )
  )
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
