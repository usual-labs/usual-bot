/**
 * Everything Usual Bot asks about newer versions, in one Worker. README.md has each address with what's
 * sent and what comes back. The files under `/files/` come from Cloudflare without running this.
 */
import { everyPublished } from './installs.js'
import { latestBuilds } from './latest.js'
import { macUpdates } from './mac.js'
import { newScreens } from './manifest.js'
import { versionsPage } from './versions.js'

export default {
  async fetch(request, env, context) {
    const { pathname } = new URL(request.url)
    if (pathname === '/v1/latest') return latestBuilds(request, env, context)
    if (pathname === '/manifest') return newScreens(request, env, context)
    if (pathname === '/published') return everyPublished(request, env)
    if (pathname === '/mac' || pathname.startsWith('/mac/')) return macUpdates(request, env, context)
    if (pathname === '/versions' || pathname.startsWith('/versions/')) return versionsPage(request, env)
    return new Response('Not found', { status: 404 })
  }
}
