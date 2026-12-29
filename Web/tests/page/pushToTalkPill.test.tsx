// @vitest-environment jsdom
import './browser'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { PushToTalkPill } from '@/features/voice/PushToTalkPill'
import type { PushToTalk } from '@/model/voice/pushToTalk'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

it('keeps the newest words in view, and all of them whole', async () => {
  const talk = (words: string) => ({ phase: { kind: 'listening' }, recipientName: 'Forge', words, levels: [], listeningProblem: null }) as unknown as PushToTalk
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const show = (words: string) => act(async () => root.render(<PushToTalkPill talk={talk(words)} keyName="Fn" />))
  // jsdom has no layout: 20 px for every 50 letters, in room for four lines.
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return Math.ceil(this.textContent!.length / 50) * 20
  })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return Math.min(80, this.scrollHeight)
  })

  await show('Tell them')
  const box = host.querySelector('[class*="max-h-20"]')!
  expect(box.className).not.toContain('mask-image')
  const long = 'Tell them the build is ready, and that the notes are in the usual place. '.repeat(6)
  await show(long)
  expect(box.textContent).toBe(long)
  expect(box.scrollTop).toBe(box.scrollHeight)
  expect(box.className).toContain('mask-image')
  await act(async () => root.unmount())
})
