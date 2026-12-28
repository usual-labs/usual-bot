/**
 * How many apps are on each version each day, for the charts on `/versions`. An update check says which
 * version is running, and the first of a day says it's the first (`Mobile/src/versionCount.ts`,
 * `Desktop/src/updates.ts`), so one phone or Mac is one in that day's total. Only the totals are kept, and
 * nothing here is logged.
 */
import { everyInstall, everyVersion } from './installs.js'
import { isTooMany } from './limit.js'

const dayMs = 86_400_000
export const dayOf = (at) => new Date(at).toISOString().slice(0, 10)

export async function countVersion(request, env, now = Date.now()) {
  const { count, was, failed } = said(request.headers.get('expo-extra-params') ?? '')
  if ((!count && !failed) || (await isTooMany(request, env))) return
  await add(env, 'iphone', now, [...everyVersion(await everyInstall(env, new URL(request.url))).map(({ id }) => id), 'installed'], { count, was, failed })
}

/** A Mac says it in the address: `count` for the first check of a day, `was` when it was counted under another version today. */
export async function countMac(request, env, version, versions, now = Date.now()) {
  const { searchParams } = new URL(request.url)
  if (searchParams.get('count') !== '1' || (await isTooMany(request, env))) return
  await add(env, 'mac', now, versions.map(({ id }) => id), { count: version, was: searchParams.get('was') })
}

async function add(env, app, now, published, { count, was, failed }) {
  const known = new Set(published)
  /** A name the page can show. Anything else counts, and its words aren't kept. */
  const named = (name) => (known.has(name) ? name : 'other')
  const row = (name, apps, failures) =>
    env.DB.prepare(
      'INSERT INTO counts (day, app, version, apps, failed) VALUES (?1, ?2, ?3, max(0, ?4), ?5) ON CONFLICT (day, app, version) DO UPDATE SET apps = max(0, apps + ?4), failed = failed + ?5'
    ).bind(dayOf(now), app, named(name), apps, failures)
  await env.DB.batch([...(count ? [row(count, 1, 0)] : []), ...(count && was ? [row(was, -1, 0)] : []), ...(failed ? [row(failed, 0, 1)] : [])])
}

/** `count="…", was="…"`, as Expo writes what the app adds to a check. */
const said = (words) => Object.fromEntries([...words.slice(0, 500).matchAll(/(?:^|,\s*)(count|was|failed)="([\w.-]{1,64})"/g)].map(([, name, value]) => [name, value]))

/** `app`'s totals of the last `length` days, today included, oldest first. */
export async function totals(env, app, length, now = Date.now()) {
  const days = Array.from({ length }, (_, index) => dayOf(now - (length - 1 - index) * dayMs))
  const { results } = await env.DB.prepare('SELECT day, version, apps, failed FROM counts WHERE day >= ?1 AND app = ?2').bind(days[0], app).all()
  return { days, rows: results }
}
