/** Port of NotificationBannerTests.swift: the table the app, the plugin and iPhone's extension share. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { bannerText } from '@/model/chat/notificationBanner'

const rows = JSON.parse(readFileSync(new URL('../../../scripts/fixtures/notification-banner.json', import.meta.url), 'utf8')) as Array<{ name: string; kind: string; input: string; output: string }>

it.each(rows.filter((row) => row.kind !== 'needsYou'))('a reply’s banner: $name', ({ input, output }) => {
  expect(bannerText(input)).toBe(output)
})
