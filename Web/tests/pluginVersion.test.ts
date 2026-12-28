import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const said = (path: string, line: RegExp) => line.exec(read(path))?.[1]

/**
 * One release number for every app and the plugin, which nobody types (decisions.md › One number for
 * every app and the plugin).
 */
describe('versions', () => {
  // Goes with the Swift apps, the last to hold the plugin's number in their source: each offers an older
  // plugin as an update, so a number raised in one place only would nag or miss one.
  it('has the plugin and the Swift apps agree on the plugin’s number, while the Swift apps are here', () => {
    const swift = said('Packages/HermesKit/Sources/HermesKit/Push/UsualPlugin.swift', /static let version = "([\d.]+)"/)
    expect(swift).toMatch(/^\d+\.\d+\.\d+$/)
    expect(said('Integrations/usual-bot/plugin.yaml', /^version:\s*"?([\d.]+)"?/m)).toBe(swift)
    expect((JSON.parse(read('Integrations/usual-bot/dashboard/manifest.json')) as { version: string }).version).toBe(swift)
    expect(said('Integrations/usual-bot/__init__.py', /^VERSION = "([\d.]+)"/m)).toBe(swift)
  })

  it('has nobody type an app’s version', () => {
    for (const app of ['Web', 'Desktop', 'Mobile']) expect([app, (JSON.parse(read(`${app}/package.json`)) as { version: string }).version]).toEqual([app, '0.0.0'])
    expect(said('Config/Shared.xcconfig', /^MARKETING_VERSION\s*=\s*([\d.]+)/m)).toBe('0.0.0')
  })

  it('has nobody type the plugin’s version or commit into the web client, the Mac app or the iPhone app', () => {
    const typed = ['Web/src', 'Web/shared', 'Desktop/src', 'Mobile/src'].flatMap((folder) =>
      readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name) && !name.includes('pages/made/'))
        .filter((name) => /usual-bot#Integrations|__PLUGIN_(VERSION|REF)__/.test(read(`${folder}/${name}`)))
        .map((name) => `${folder}/${name}`)
    )
    // Where it's read, and where each build puts it.
    expect(typed.sort()).toEqual(['Mobile/src/globals.d.ts', 'Mobile/src/phone/globals.ts', 'Web/src/model/plugin.ts', 'Web/src/vite-env.d.ts'])
    expect(read('Web/src/model/plugin.ts')).not.toMatch(/version: '\d/)
  })
})
