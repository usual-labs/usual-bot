// @vitest-environment jsdom
/** Usual Bot Desktop's links: what Copy Link copies, and one that comes while the app is locked. */
import './browser'
import { desk } from './desktopBridge'
import { openPage } from './openPage'
import { act } from 'react'
import { expect, it } from 'vitest'
import { linkToCopy } from '@/features/shell/chatLinks'
import { openOwnLink } from '@/features/shell/appLinks'
import { workAddress } from '@/demo/work'
import { copiedLink, linkTag } from '@/model/links/appLink'

it('copies the apps’ own link, as the page’s address opens nowhere else', async () => {
  const page = await openPage('/g/{gateway}/c/forge')
  const gateway = page.app.active!
  expect(linkToCopy(gateway, 'forge')).toBe(copiedLink('forge', workAddress))
  expect(linkToCopy(gateway, 'room:launch')).toBe(`usualbot://chat/room:launch?gateway=${linkTag(workAddress)}`)
})

it('waits for the app to be unlocked', async () => {
  const page = await openPage('/g/{gateway}/c/forge')
  await desk.fire('lock', { ...desk.lock, isOn: true, isLocked: true })
  await act(async () => void openOwnLink('usualbot://chat/ops', 'system'))
  await page.settle(20)
  expect(window.location.pathname).toBe('/g/demo-work/c/forge')
  await desk.fire('lock', { ...desk.lock, isOn: true, isLocked: false })
  await page.settle(20)
  expect(window.location.pathname).toBe('/g/demo-work/c/ops')
})
