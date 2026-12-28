/**
 * How many iPhones are on each version each day, for the charts on `/versions`. An update check says
 * which version is running, and the first of a day says it's the first (`Mobile/src/versionCount.ts`), so
 * one phone is one in that day's total. Only the totals are kept, and nothing here is logged.
 */
import { everyInstall, everyVersion } from './installs.js'
import { isTooMany } from './limit.js'

const dayMs = 86_400_000
export const dayOf = (at) => new Date(at).toISOString().slice(0, 10)

export async function countVersion(request, env, now = Date.now()) {
  const { count, was, failed } = said(request.headers.get('expo-extra-params') ?? '')
  if ((!count && !failed) || (await isTooMany(request, env))) return
  const known = new Set(everyVersion(await everyInstall(env, new URL(request.url))).map(({ id }) => id)).add('installed')
  /** A name the page can show. Anything else counts, and its words aren't kept. */
  const named = (name) => (known.has(name) ? name : 'other')
  const add = (name, apps, failures) =>
    env.DB.prepare(
      'INSERT INTO counts (day, app, version, apps, failed) VALUES (?1, ?2, ?3, max(0, ?4), ?5) ON CONFLICT (day, app, version) DO UPDATE SET apps = max(0, apps + ?4), failed = failed + ?5'
    ).bind(dayOf(now), 'iphone', named(name), apps, failures)
  await env.DB.batch([...(count ? [add(count, 1, 0)] : []), ...(count && was ? [add(was, -1, 0)] : []), ...(failed ? [add(failed, 0, 1)] : [])])
}

/** `count="…", was="…"`, as Expo writes what the app adds to a check. */
const said = (words) => Object.fromEntries([...words.slice(0, 500).matchAll(/(?:^|,\s*)(count|was|failed)="([\w.-]{1,64})"/g)].map(([, name, value]) => [name, value]))

/** The totals of the last `length` days, today included, oldest first. */
export async function totals(env, length, now = Date.now()) {
  const days = Array.from({ length }, (_, index) => dayOf(now - (length - 1 - index) * dayMs))
  const { results } = await env.DB.prepare('SELECT day, version, apps, failed FROM counts WHERE day >= ?1').bind(days[0]).all()
  return { days, rows: results }
}
