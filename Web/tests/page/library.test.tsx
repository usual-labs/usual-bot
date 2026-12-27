// @vitest-environment jsdom
/** The desktop app's Library: a click chooses, Space is Quick Look and Return opens, as in the Mac app's list. */
import './browser'
import { desk } from './desktopBridge'
import { openPage } from './openPage'
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'

beforeEach(() => void (desk.did.length = 0))

const row = (name: string) => [...document.querySelectorAll<HTMLElement>('[data-library-row]')].find((element) => element.getAttribute('aria-label')?.includes(name))!
const asked = () => desk.did.filter(([name]) => ['open', 'quickLook', 'shareLink'].includes(name)).map(([name, value]) => [name, value])

async function click(target: HTMLElement, detail: number) {
  await act(async () => void target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail })))
}

describe('the Library', () => {
  it('opens a room’s file on Return, and looks at it on Space, but not on a click', async () => {
    const page = await openPage('/g/{gateway}/r/launch')
    await desk.fire('onCommand', 'library')
    await page.settle(50)
    expect(row('launch-checklist.md').getAttribute('aria-label')).toMatch(/^File, launch-checklist\.md, Launch crew · You/)

    await click(row('launch-checklist.md'), 1)
    await page.settle(20)
    expect(asked()).toEqual([])
    await page.key(row('launch-checklist.md'), ' ')
    await page.settle(20)
    expect(asked()).toEqual([['quickLook', 'launch-checklist.md']])
    await click(row('launch-checklist.md'), 0)
    await page.settle(20)
    expect(asked()).toEqual([
      ['quickLook', 'launch-checklist.md'],
      ['open', 'launch-checklist.md']
    ])
  })
})
