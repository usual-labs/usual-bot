/**
 * `/mac`: which version a Mac should be on, from the table `Desktop/scripts/publish-update.mjs` adds to.
 * The app's updater (Squirrel, in Electron) takes only an app signed with the same certificate, so
 * whoever changes that table can send a Mac to an older version of ours and to nothing else.
 */
import { countMac } from './counts.js'
import { allStops } from './stops.js'

const shape = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
const headers = { 'cache-control': 'no-store' }

/** Below zero when `a` is the older version. */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

/** Every version published for the Mac, newest first. */
export const everyMac = (env) => versionsIn(env, 'mac')

/** The Mac's betas that weren't promoted, newest first. */
export async function everyMacBeta(env) {
  try {
    return (await versionsIn(env, 'mac_betas')).map((version) => ({ ...version, beta: true }))
  } catch (error) {
    // Deployed before its table was made: everyone else still gets their updates.
    console.warn('No betas:', error.message)
    return []
  }
}

async function versionsIn(env, table) {
  const { results } = await env.DB.prepare(`SELECT version, url, words, made_from, at FROM ${table}`).all()
  return results
    .map(({ version, url, words, made_from, at }) => ({ id: version, url, words, commit: made_from, at: new Date(at).toISOString() }))
    .sort((a, b) => compareVersions(b.id, a.id))
}

/** What a Mac that wants betas chooses from. Only the newest beta: a stopped one goes back to what everyone has. */
const withBeta = (versions, [beta]) => (beta ? [beta, ...versions].sort((a, b) => compareVersions(b.id, a.id)) : versions)

/** What a Mac on `version` should have instead, or `null` when it's where it should be. */
export function updateFor(version, versions, stops) {
  const best = versions.find(({ id }) => !stops.has(id))
  if (!best || best.id === version) return null
  // Newer than what's out: a version being tried before it's published. Only a stop takes one back.
  if (compareVersions(best.id, version) < 0 && !stops.has(version)) return null
  return best
}

export async function macUpdates(request, env, context) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405, headers: { allow: 'GET, HEAD' } })
  const { pathname, searchParams } = new URL(request.url)
  const version = pathname === '/mac' ? searchParams.get('version') : pathname.slice('/mac/'.length)
  if (!version || !shape.test(version)) return new Response('This address is for the Usual Bot app.', { status: 400 })
  const [versions, betas, stops] = await Promise.all([everyMac(env), everyMacBeta(env), allStops(env)])

  // Where that version is, for the updater, which was told which one to get.
  if (pathname !== '/mac') {
    const wanted = [...versions, ...betas].find(({ id }) => id === version && !stops.has(id))
    return wanted ? answer(wanted) : new Response('Not found', { status: 404 })
  }
  // After the answer, which doesn't depend on it.
  if (request.method === 'GET') context.waitUntil(countMac(request, env, version, [...versions, ...betas]).catch((error) => console.warn('Not counted:', error.message)))
  const offered = updateFor(version, searchParams.get('channel') === 'beta' ? withBeta(versions, betas) : versions, stops)
  return offered ? answer(offered) : new Response(null, { status: 204, headers })
}

/** As Squirrel reads it: it wants the time without a fraction. */
const answer = ({ id, url, words, at }) => Response.json({ url, name: id, notes: words, pub_date: at.replace(/\.\d+Z$/, 'Z') }, { headers })
