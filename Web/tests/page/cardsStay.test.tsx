// @vitest-environment jsdom
/** A card waiting on you stays where it is as the chat's history comes in: taken out and put back, a press on it was lost. */
import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { openPage } from './openPage'

it('leaves the card in the page while the history loads', async () => {
  const taken: Node[] = []
  const watcher = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.removedNodes) if (node instanceof Element && node.querySelector('[data-waiting-cards]')) taken.push(node)
  })
  watcher.observe(document, { childList: true, subtree: true })
  const page = await openPage('/g/{gateway}/c/forge')
  await act(async () => vi.waitFor(() => expect(page.app.active!.thread('forge').transcriptLoad).toBe(1), { timeout: 10_000 }))
  await page.settle(100)
  watcher.disconnect()
  expect(document.querySelector('[data-waiting-cards]')?.textContent).toContain('Forge wants to run a command')
  expect(taken).toEqual([])
})
