// @vitest-environment jsdom
/** A long notice's line and card (src/features/thread/Notice.tsx). */
import './browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { askHermesRequests } from '@/features/askHermes/askHermes'
import { Notice } from '@/features/thread/Notice'

let root: Root
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const press = (label: string) =>
  act(() => [...document.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent) === label)!.click())

it('opens onto its card, and asks the main Bot from there', () => {
  const text = '✓ Plugins updated automatically: google (b39209a8 → 4ddf7c2c), qqbot (a2cd37a6 → 29d4315d). Turn this off with `hermes plugins auto-update off`.'
  act(() => root.render(<Notice content={{ kind: 'notice', text }} />))
  expect(document.body.textContent).not.toContain('google')
  press('Show More: ✓ 2 plugins updated')
  expect(document.body.textContent).toContain('b39209a8 → 4ddf7c2c')
  press('Ask Main Bot to Turn This Off')
  expect(askHermesRequests.shown?.message).toContain('hermes plugins auto-update off')
  askHermesRequests.close()
  press('Show Less: ✓ 2 plugins updated')
  expect(document.body.textContent).not.toContain('google')
})
