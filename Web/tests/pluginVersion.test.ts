import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { UsualPlugin } from '@/model/plugin'

/**
 * The web client, the Apple apps and the plugin must agree on the plugin's version: each offers an
 * older plugin as an update, so a version bumped in one place only would nag or miss an update.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

describe('the usual-bot plugin version', () => {
  it('is the same in the web client, the Apple apps and the plugin', () => {
    const swift = /static let version = "([\d.]+)"/.exec(read('Packages/HermesKit/Sources/HermesKit/Push/UsualPlugin.swift'))?.[1]
    const yaml = /^version:\s*"?([\d.]+)"?/m.exec(read('Integrations/usual-bot/plugin.yaml'))?.[1]
    const manifest = (JSON.parse(read('Integrations/usual-bot/dashboard/manifest.json')) as { version: string }).version
    const python = /^VERSION = "([\d.]+)"/m.exec(read('Integrations/usual-bot/__init__.py'))?.[1]
    expect(swift).toBe(UsualPlugin.version)
    expect(yaml).toBe(UsualPlugin.version)
    expect(manifest).toBe(UsualPlugin.version)
    expect(python).toBe(UsualPlugin.version)
  })
})
