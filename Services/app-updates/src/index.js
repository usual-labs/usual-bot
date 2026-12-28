/**
 * Tells the React Native app whether newer screens are published for it, over the open Expo Updates
 * protocol (https://docs.expo.dev/technical-specs/expo-updates-1/). `Mobile/scripts/publish.mjs`
 * writes the answers, already signed, one for each native build the app can be on (its runtime).
 * Nothing about the phone that asks is kept: only how many are on each version (`counts.js`), for the
 * page that can stop one (`versions.js`). It also adds up which features are used, from people who turned
 * that on (`features.js`).
 */
import { countVersion } from './counts.js'
import { countFeatures, sendFeatures } from './features.js'
import { stoppedAt } from './stops.js'
import { versionsPage } from './versions.js'

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url)
    if (url.pathname === '/versions' || url.pathname.startsWith('/versions/')) return versionsPage(request, env)
    if (url.pathname === '/count') return countFeatures(request, env)
    if (url.pathname !== '/manifest') return new Response('Not found', { status: 404 })
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405, headers: { allow: 'GET, HEAD' } })

    const platform = request.headers.get('expo-platform') ?? ''
    const runtime = request.headers.get('expo-runtime-version') ?? ''
    if (!/^(ios|android)$/.test(platform) || !/^[\w.-]{1,100}$/.test(runtime)) return new Response('This address is for the Usual Bot app.', { status: 400 })
    // After the answer, which doesn't depend on it.
    if (request.method === 'GET' && platform === 'ios') context.waitUntil(countVersion(request, env).catch((error) => console.warn('Not counted:', error.message)))

    const found = await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))
    // Nothing for this build.
    if (!found.ok) return nothingNew()
    const published = await found.json()
    const newest = JSON.parse(published.manifest)
    // Not knowing whether it's stopped is no reason to hand it out: the app asks again.
    const isStopped = (await stoppedAt(env, newest.id)) !== null
    const offered = isStopped ? published.back : published
    if (!offered) return nothingNew()

    const current = request.headers.get('expo-current-update-id')?.toLowerCase()
    const { id, extra } = isStopped ? JSON.parse(offered.manifest) : newest
    if (current && (current === id || extra?.returnsTo?.ids.includes(current))) return nothingNew()

    // The very bytes that were signed.
    return new Response(offered.manifest, { headers: { ...protocol, 'content-type': 'application/expo+json; charset=utf-8', 'expo-signature': offered.signature } })
  },
  async scheduled(_event, env) {
    await sendFeatures(env)
  }
}

const protocol = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' }
const nothingNew = () => new Response(null, { status: 204, headers: protocol })
