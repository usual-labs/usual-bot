/** Settings' pages, where old addresses land, and what Search finds (src/model/settings/settingsMap.ts). */
import { describe, expect, it } from 'vitest'
import { searchSettings, settingsEntries, settingsPageIds, settingsPageOf } from '@/model/settings/settingsMap'

describe('the pages', () => {
  it('has each page once, and sends old addresses where their settings went', () => {
    expect(new Set(settingsPageIds).size).toBe(settingsPageIds.length)
    expect(settingsPageOf('connection')).toBe('gateway')
    expect(settingsPageOf('plugins')).toBe('apps')
    expect(settingsPageOf('models')).toBeNull()
    expect(settingsPageOf(null)).toBeNull()
  })

  it('puts every setting on a page there is', () => {
    for (const item of settingsEntries) expect(settingsPageIds).toContain(item.page)
  })
})

describe('search', () => {
  it('finds a setting by its name first, then by the words around it', () => {
    const found = searchSettings('notif', 'mac').map(({ label }) => label)
    expect(found[0]).not.toBe('Show previews')
    expect(found).toContain('Show previews')
    expect(searchSettings('dark', 'mac').map(({ label }) => label)).toEqual(['Theme'])
  })

  it('finds what Labs shortened by its old name', () => {
    for (const words of ['show posts from x', 'show what a bot is doing', 'show bots screen in its chat', 'reply shading']) expect(searchSettings(words, 'mac').map(({ page }) => page)).toContain('labs')
  })

  it('needs every word, and ignores case, accents and apostrophes', () => {
    expect(searchSettings('BOTS BROWSER', 'mac').map(({ label }) => label)).toContain('Picture quality')
    expect(searchSettings('bots browser zebra', 'mac')).toEqual([])
    expect(searchSettings('   ', 'mac')).toEqual([])
  })

  it('finds only what this app has', () => {
    expect(searchSettings('spelling', 'mac').map(({ label }) => label)).toEqual(['Check spelling while typing'])
    expect(searchSettings('spelling', 'iphone')).toEqual([])
    expect(searchSettings('tailscale', 'iphone')).toHaveLength(1)
    expect(searchSettings('tailscale', 'mac')).toEqual([])
    // A browser has neither app's own.
    expect(searchSettings('spelling', null)).toEqual([])
    expect(searchSettings('theme', null).map(({ label }) => label)).toEqual(['Theme'])
  })
})
