// @vitest-environment jsdom
/** Artifacts on the Mac, over the demo's: their cards, tabs and Space (src/features/artifacts). A page's own frame doesn't run in jsdom. */
import './browser'
import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { pagePrompt } from '@/model/artifacts/pagePrompt'
import { panesOf } from '@/model/pane/panes'
import { tabKey } from '@/model/pane/tabs'
import { nameOf, openPage, type Page, tabs } from './openPage'

const tiles = () => [...document.querySelectorAll('[data-slot=space] ul[aria-label=Artifacts] button')].map((tile) => tile.textContent)
const shown = () => [...document.querySelectorAll<HTMLElement>('[role=tabpanel]')].find((panel) => !panel.hidden)!
const items = () => [...document.querySelectorAll('[role^=menuitem]')].map(nameOf)
const frame = () => shown().querySelector('iframe')

/** Presses what opens on a press of the mouse, such as a menu. */
async function openMenu(page: Page, name: string) {
  await page.key(page.button(name), 'Enter')
  await page.settle()
}

it('has a Bot’s at the top of its Space, and opens one in a tab of its own', async () => {
  const page = await openPage('/g/{gateway}/c/atlas/tab/space')
  await vi.waitFor(() => expect(tiles()).toEqual([expect.stringMatching(/^Launch boardPinned · updated/), expect.stringMatching(/^SignupsMade/)]))
  await page.press(/^SignupsMade/)
  await page.settle(20)
  expect(tabs()).toEqual(['Space', '[Signups]'])
  expect(frame()?.getAttribute('sandbox')).not.toContain('allow-same-origin')
  // Its site is asked for in the tab, and the page is there meanwhile.
  expect(shown().textContent).toContain('Let Signups load from stats.example.com?')
  await page.press('Allow')
  await page.settle(20)
  expect(frame()?.src).toContain('stats.example.com')
  await openMenu(page, 'Signups Options')
  expect(items()).toEqual(['Open in New Window', 'Show in Chat', 'Ask Atlas to Change It', 'stats.example.comRemove', 'Delete Artifact'])
  expect(document.querySelector('[role=menu]')?.textContent).toContain('Can load from')
})

it('asks before it deletes one, and then closes its tab and says so in the chat', async () => {
  const page = await openPage('/g/{gateway}/c/atlas/tab/artifact::launch-board')
  await page.settle(20)
  expect(tabs()).toEqual(['Space', '[Launch board]'])
  await openMenu(page, 'Launch board Options')
  await page.press('Delete Artifact')
  await page.settle(20)
  const question = document.querySelector('[role=alertdialog]')!
  expect(question.textContent).toContain('Delete Launch board?')
  await act(async () => [...question.querySelectorAll('button')].find((button) => button.textContent === 'Delete')!.click())
  await page.settle(50)
  expect(tabs()).toEqual(['[Space]'])
  expect(tiles()).toEqual([expect.stringMatching(/^Signups/)])
  expect(document.querySelector('[role=log]')?.textContent).toContain('Launch board was deleted')
})

it('shows this device’s copy offline, and says it can’t be changed', async () => {
  const page = await openPage('/g/{gateway}/c/atlas/tab/artifact::launch-board', { flags: 'demo-link-down' })
  await page.settle(50)
  expect(shown().textContent).toMatch(/Offline\. This is from .*, and can’t be changed until you’re back\./)
  expect(frame()).not.toBeNull()
})

it('has a room’s members’ in its Space, by whose they are', async () => {
  const page = await openPage('/g/{gateway}/r/launch/tab/space')
  await vi.waitFor(() => expect(tiles()).toEqual([expect.stringMatching(/^Press listScribe’s · made/)]))
  await page.press(/^Press list/)
  await page.settle(20)
  expect(tabs().at(-1)).toBe('[Press list]')
  expect(shown().textContent).toContain('Scribe’s · made')
  // Pin is for its Bot's own Space.
  expect(page.has('Pin')).toBe(false)
})

/** Atlas's chat, and what its launch board sends there, as its page does on a press. */
async function board() {
  const page = await openPage('/g/{gateway}/c/atlas')
  await page.settle(20)
  const thread = page.app.active!.thread('atlas')
  const send = (words: string) => act(async () => void (await thread.sendFromWidget(pagePrompt({ id: 'launch-board', name: 'Launch board' }, words))))
  const chat = () => document.querySelector('[role=log]')!
  const line = () => [...chat().querySelectorAll('button')].find((button) => nameOf(button).startsWith('From Launch board'))
  return { page, send, chat, line }
}

it('shows what a page sent as a line in the chat, and the Bot’s answer under it', async () => {
  const { page, send, chat, line } = await board()
  expect(line()).toBeUndefined()
  await send('What should we do next?')
  expect(line()?.textContent).toBe('From Launch board: What should we do next?')
  expect(chat().textContent).not.toContain('usual-bot-artifact-prompt')
  await vi.waitFor(() => expect(chat().textContent).toContain('The pricing page'), { timeout: 8_000, interval: 100 })
  expect(line()?.textContent).toBe('From Launch board: What should we do next?')
  await page.settle()
})

it('shows a page’s words as they are, with nothing in them to press or load', async () => {
  const { send, chat, line } = await board()
  const words = 'Sum up:\n![chart](https://elsewhere.example.com/x.png) [here](https://elsewhere.example.com) <img src=x>'
  await send(words)
  expect(line()?.textContent).toBe(`From Launch board: ${words.replaceAll('\n', ' ')}`)
  const pictures = chat().querySelectorAll('img').length
  await act(async () => line()!.click())
  // Open, the words are there once, whole.
  expect(line()?.textContent).toBe('From Launch board')
  const whole = [...chat().querySelectorAll('p')].find((each) => each.textContent === words)
  expect(whole?.children.length).toBe(0)
  expect([chat().querySelectorAll('img').length, chat().querySelector('a[href*="elsewhere.example.com"]')]).toEqual([pictures, null])
})

it('says whose words wait in the queue while a reply runs', async () => {
  const { page, send } = await board()
  await send('What should we do next?')
  await send('And after that?')
  const words = document.querySelector('[aria-label="Queued from Launch board: And after that?"]')!
  expect(words.textContent).toBe('From Launch board: And after that?')
  // Only taking it back is yours.
  const around = words.closest('li') ?? words.parentElement!
  expect([...around.querySelectorAll('button')].map(nameOf)).toEqual(['Remove'])
  await act(async () => around.querySelector('button')!.click())
  expect(page.app.active!.thread('atlas').queue.filter(({ isFromWidget }) => isFromWidget)).toEqual([])
})

it('has a widget’s way into a tab while it loads too, so the chat doesn’t move once it has', async () => {
  const seen = new Set<string>()
  const watch = new MutationObserver(() => {
    const widget = document.querySelector('[aria-label="Widget disk.html"]')
    if (widget) seen.add(`${widget.querySelector('[role=status]') ? 'loading' : 'here'}: ${[...widget.querySelectorAll('button')].map(nameOf)}`)
  })
  watch.observe(document.body, { childList: true, subtree: true })
  await openPage('/g/{gateway}/c/ops')
  await vi.waitFor(() => expect(document.querySelector('iframe[title="Widget disk.html"]')).not.toBeNull())
  watch.disconnect()
  expect([...seen]).toEqual(['loading: Open in Tab', 'here: Open in Tab'])
})

it('opens a widget from its message in a tab', async () => {
  const page = await openPage('/g/{gateway}/c/ops')
  await vi.waitFor(() => expect(page.has('Open in Tab')).toBe(true))
  await page.press('Open in Tab')
  await vi.waitFor(() => expect(frame()).not.toBeNull())
  expect(tabs().at(-1)).toBe('[Disk]')
  expect(panesOf(page.app.active!).of('ops').tabs.map(tabKey)).toEqual([expect.stringMatching(/^widget::.*disk\.html$/)])
})
