/**
 * Tells the React Native app whether newer screens are published for it, over the open Expo Updates
 * protocol (https://docs.expo.dev/technical-specs/expo-updates-1/). `Mobile/scripts/publish.mjs`
 * writes the answers, already signed, one for each native build the app can be on (its runtime).
 * Nothing about the phone that asks is kept.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/manifest') return new Response('Not found', { status: 404 })
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405, headers: { allow: 'GET, HEAD' } })

    const platform = request.headers.get('expo-platform') ?? ''
    const runtime = request.headers.get('expo-runtime-version') ?? ''
    if (!/^(ios|android)$/.test(platform) || !/^[\w.-]{1,100}$/.test(runtime)) return new Response('This address is for the Usual Bot app.', { status: 400 })

    const found = await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))
    // Nothing for this build, or it's on the newest already.
    if (!found.ok) return new Response(null, { status: 204, headers: protocol })
    const { manifest, signature } = await found.json()
    const current = request.headers.get('expo-current-update-id')?.toLowerCase()
    if (JSON.parse(manifest).id === current) return new Response(null, { status: 204, headers: protocol })

    // The very bytes that were signed.
    return new Response(manifest, { headers: { ...protocol, 'content-type': 'application/expo+json; charset=utf-8', 'expo-signature': signature } })
  }
}

const protocol = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' }
