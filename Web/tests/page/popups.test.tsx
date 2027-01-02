// @vitest-environment jsdom
/** What a Bot did in another chat, said in the window, in both of Labs' looks. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { besideName } from '@/components/ui/popupPlace'
import { Toaster } from '@/components/ui/sonner'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { labs, type PopupLook } from '@/model/settings/labs'
import { openPage, type Page } from './openPage'

afterEach(() =>
  act(async () => {
    toast.dismiss()
    labs.setPopupLook('card')
  })
)

const popup = () => document.querySelector('.chat-popup')

/** It fades first, then goes: each a draw of its own. */
async function gone(page: Page) {
  for (let tries = 0; tries < 20 && popup(); tries++) await page.settle(50)
  expect(popup()).toBeNull()
}

async function alerted(look: PopupLook, alert: AgentAlert) {
  labs.setPopupLook(look)
  const page = await openPage('/g/{gateway}/c/atlas')
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<MemoryRouter><Toaster /></MemoryRouter>))
  await act(async () => {
    const model = page.app.active!
    model.events.emit('alert', { contact: model.contact('forge')!, alert })
  })
  await page.settle(50)
  return page
}

describe.each<PopupLook>(['card', 'pill'])('a popup as a %s', (look) => {
  it('says who needs you, and opens the chat', async () => {
    const page = await alerted(look, { id: 'one', kind: 'needsYou', preview: 'Wants to run a command' })
    expect(document.querySelector(`.popups-${look}`)).not.toBeNull()
    expect(popup()?.textContent).toContain('Forge needs you')
    expect(popup()?.textContent).toContain('Wants to run a command')
    await page.press('Answer Forge')
    await gone(page)
    expect(window.location.pathname).toContain('/c/forge')
  })

  it('closes without opening anything', async () => {
    const page = await alerted(look, { id: 'two', kind: 'message', preview: 'The release notes are ready.' })
    expect(page.has('Open Forge')).toBe(true)
    await page.press('Close')
    await gone(page)
    expect(window.location.pathname).toContain('/c/atlas')
  })
})

describe('where the pill goes', () => {
  const box = (left: number, right: number) => ({ getBoundingClientRect: () => new DOMRect(left, 9, right - left, 36) })
  const bar = (name: [number, number], buttons: [number, number]) => ({ ...box(name[0], buttons[1]), firstElementChild: box(...name), lastElementChild: box(...buttons) }) as unknown as Element

  it('is between the name and the buttons, level with them', () => {
    expect(besideName(bar([300, 400], [1000, 1080]))).toEqual({ left: 412, width: 576, top: 9 })
  })

  it('is under the bar when they’re close together', () => {
    expect(besideName(bar([300, 400], [600, 680]))).toEqual({ left: 300, width: 380, top: 53 })
  })

  it('is across the window where there’s no chat', () => {
    expect(besideName(null, 800)).toEqual({ left: 12, width: 776, top: 62 })
  })
})
