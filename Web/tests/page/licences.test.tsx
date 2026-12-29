// @vitest-environment jsdom
/** Licenses and Credits: the list the build made, and each license opening under its line. */
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { LicencesDialog } from '@/features/settings/Licences'

afterEach(() => vi.unstubAllGlobals())

async function open(answer: Response) {
  vi.stubGlobal('fetch', async () => answer)
  document.body.replaceChildren()
  await act(async () => createRoot(document.body.appendChild(document.createElement('div'))).render(<LicencesDialog open onOpenChange={() => undefined} />))
  return document.querySelector<HTMLElement>('[role=dialog]')!
}
const press = (within: HTMLElement, words: string) => act(async () => [...within.querySelectorAll('button')].find((button) => button.textContent?.startsWith(words))!.click())

it('lists every part, and opens one’s license', async () => {
  const dialog = await open(Response.json({ parts: [{ name: 'idb', licence: 'ISC', texts: [1] }, { name: 'react', licence: 'MIT', texts: [0, 1] }, { name: 'bare', licence: 'MIT', texts: [] }], texts: ['Meta’s words', 'ISC words'] }))
  expect(dialog.textContent).not.toContain('Meta’s words')
  await press(dialog, 'react')
  expect(dialog.querySelector('pre')?.textContent).toBe('Meta’s words\n\n\nISC words')
  await press(dialog, 'bare')
  expect(dialog.querySelectorAll('pre')).toHaveLength(1)
  expect(dialog.querySelector('pre')?.textContent).toBe('bare is under the MIT license. The package has no license file of its own.')
  await press(dialog, 'Chromium')
  expect(desk.did.at(-1)?.[0]).toBe('showChromiumLicences')
})

it('says where the list is in an app that runs from its source', async () => {
  const dialog = await open(new Response('', { status: 404 }))
  expect(dialog.textContent).toContain('The list comes with the finished app.')
})
