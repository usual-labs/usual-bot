/**
 * `/manifest`: tells the React Native app whether newer screens are published for it, over the open
 * Expo Updates protocol (https://docs.expo.dev/technical-specs/expo-updates-1/).
 * `Mobile/scripts/publish.mjs` writes the answers, already signed, one for each native build the app
 * can be on (its runtime).
 * Nothing about the phone that asks is kept: only how many are on each version (`counts.js`), for the
 * page that can stop one (`versions.js`).
 */
import { countVersion } from './counts.js'
import { stoppedAt } from './stops.js'

/** Whether the phone asked for betas (`Mobile/src/updates.ts`). */
const wantsBetas = (request) => /(?:^|,\s*)channel="beta"/.test((request.headers.get('expo-extra-params') ?? '').slice(0, 500))

export async function newScreens(request, env, context) {
  const url = new URL(request.url)
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405, headers: { allow: 'GET, HEAD' } })

  const platform = request.headers.get('expo-platform') ?? ''
  const runtime = request.headers.get('expo-runtime-version') ?? ''
  if (!/^(ios|android)$/.test(platform) || !/^[\w.-]{1,100}$/.test(runtime)) return new Response('This address is for the Usual Bot app.', { status: 400 })
  // After the answer, which doesn't depend on it.
  if (request.method === 'GET' && platform === 'ios') context.waitUntil(countVersion(request, env).catch((error) => console.warn('Not counted:', error.message)))

  const found = await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))
  // Nothing for this build.
  if (!found.ok) return nothingNew()
  const all = await found.json()
  const current = request.headers.get('expo-current-update-id')?.toLowerCase()
  // Whoever left betas keeps the one they have until a newer version is out for everyone, unless it's stopped. A
  // beta is always newer than what everyone gets: publishing for everyone takes its place.
  const isOnBeta = all.beta && JSON.parse(all.beta.manifest).id === current
  const published = all.beta && (isOnBeta || wantsBetas(request)) ? all.beta : all
  // Only a beta is out for this build.
  if (!published.manifest) return nothingNew()
  const newest = JSON.parse(published.manifest)
  // Not knowing whether it's stopped is no reason to hand it out: the app asks again.
  const isStopped = (await stoppedAt(env, newest.id)) !== null
  const offered = isStopped ? published.back : published
  if (!offered) return nothingNew()

  const { id, extra } = isStopped ? JSON.parse(offered.manifest) : newest
  // `installed`: the screens the app came with, which have an ID of their own on each phone.
  const running = current && current === request.headers.get('expo-embedded-update-id')?.toLowerCase() ? 'installed' : current
  if (running && (running === id || extra?.returnsTo?.ids.includes(running))) return nothingNew()

  // The very bytes that were signed.
  return new Response(offered.manifest, { headers: { ...protocol, 'content-type': 'application/expo+json; charset=utf-8', 'expo-signature': offered.signature } })
}

const protocol = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' }
const nothingNew = () => new Response(null, { status: 204, headers: protocol })
