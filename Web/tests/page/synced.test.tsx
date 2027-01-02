// @vitest-environment jsdom
/** Settings you sync: the mark beside a setting, the list in General, and the warning before a shared key goes. */
import { expect, it } from 'vitest'
import { act } from 'react'
import { shadeDemo } from '@/demo/shades'
import { labs } from '@/model/settings/labs'
import { syncedOf } from '@/model/settings/Synced'
import { openPage } from './openPage'

it('has a mark beside each setting that can sync, with the choice in its menu', async () => {
  const page = await openPage('/settings/general')
  await page.settle(10)
  expect(page.has('Sync Theme: on')).toBe(true)
  expect(page.has('Sync Send messages with: off')).toBe(true)
  expect(page.has(/^Sync Zoom/)).toBe(false)
  await page.key(page.button('Sync Send messages with: off'), 'Enter')
  await page.press(/^All My Devices/)
  await page.settle(10)
  expect(syncedOf(page.app.active!).isSynced('sendKey')).toBe(true)
})

it('lists them all in General, and syncs all or none', async () => {
  const page = await openPage('/settings/general')
  await page.settle(10)
  await page.press(/^Synced settings/)
  expect(page.text()).toContain('Your API key goes too.')
  await page.press('Sync All')
  await page.settle(10)
  const synced = syncedOf(page.app.active!)
  expect(synced.count).toBe(synced.settings.length)
  await page.press('Sync None')
  await page.settle(10)
  await act(async () => document.getElementById('synced-back')!.click())
  expect(page.button(/^Synced settings/).textContent).toContain('None')
})

it('says so before a key goes from every device', async () => {
  const page = await openPage('/settings/labs')
  act(() => {
    shadeDemo()
    labs.setShades(true)
    syncedOf(page.app.active!).choose(['shades'], true)
  })
  await page.settle(600)
  await page.press(/^Remove the /)
  expect(page.text()).toContain('Remove this key from all your devices?')
  await page.press('Remove')
  await page.settle(10)
  expect(page.has(/^Remove the /)).toBe(false)
  act(() => labs.setShades(false))
})

it('says the plugin needs an update when it’s older', async () => {
  const page = await openPage('/settings/general', { flags: 'demo-plugin-update' })
  await page.settle(10)
  await page.press(/^Synced settings/)
  expect(page.text()).toContain('Update the Usual Bot plugin to sync.')
  expect(page.button('Sync All').disabled).toBe(true)
})
