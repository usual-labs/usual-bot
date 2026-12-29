import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BuildInfo } from '../shared/api.js'

// Web/, whether this runs from server/ (tsx) or from the build in dist-server/server/.
const above = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = basename(above) === 'dist-server' ? dirname(above) : above

function buildInfo(): BuildInfo {
  try {
    return JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')) as BuildInfo
  } catch {
    // The packaged app has one (Desktop/scripts/app.mjs); a checkout doesn't.
    return { version: '0.0.0', build: 0, commit: 'local' }
  }
}

export const config = {
  port: Number(process.env.PORT ?? 8788),
  /** This machine only. */
  host: '127.0.0.1',
  dataDir: resolve(process.env.USUALBOT_DATA ?? join(root, 'data')),
  staticDir: resolve(process.env.USUALBOT_STATIC ?? join(root, 'dist')),
  demo: process.env.USUALBOT_DEMO === '1',
  build: buildInfo()
}
