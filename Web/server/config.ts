import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BuildInfo } from '../shared/api.js'

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

// Web/, whether this runs from server/ (tsx) or from the build in dist-server/server/.
const above = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = basename(above) === 'dist-server' ? dirname(above) : above

function buildInfo(): BuildInfo {
  // A build writes version.json; a checkout has none.
  for (const path of [join(root, 'version.json'), join(root, '..', 'version.json')]) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as BuildInfo
    } catch {
      // Not there: try the next place.
    }
  }
  return { version: '0.0.0', build: 0, commit: 'local' }
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  /** Listen only on this machine unless the deployer says otherwise. */
  host: process.env.HOST ?? '127.0.0.1',
  dataDir: resolve(process.env.USUALBOT_DATA ?? join(root, 'data')),
  staticDir: resolve(process.env.USUALBOT_STATIC ?? join(root, 'dist')),
  /** Extra host names the page may be opened at, besides IP addresses, localhost and *.ts.net. */
  hosts: list(process.env.USUALBOT_HOSTS),
  /** Gateway addresses that may be added; empty allows any. */
  allowedGateways: list(process.env.USUALBOT_ALLOWED_GATEWAYS),
  demo: process.env.USUALBOT_DEMO === '1',
  /** Only images our workflow builds ask whether a newer build exists. */
  updates: process.env.USUALBOT_UPDATES === '1',
  updatesURL: process.env.USUALBOT_UPDATES_URL ?? 'https://bot.usual.dev/v1/latest',
  build: buildInfo()
}
