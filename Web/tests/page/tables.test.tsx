// @vitest-environment jsdom
/** A reply's table on its card, and expanded (src/features/thread/ReplyTable.tsx, TableViewer.tsx). */
import './browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { MessageMenuContext } from '@/features/thread/messageActions'
import { MessageMarkdown } from '@/features/thread/MessageText'

const text = 'Prices:\n\n| Name | Price |\n| --- | ---: |\n| Beta | $20 |\n| Alpha | $5 |\n| Gamma | $100 |'
let root: Root
const written: string[] = []

beforeEach(async () => {
  written.length = 0
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async (words: string) => void written.push(words)) } })
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.getElementById('root')!)
  await act(async () =>
    root.render(
      <ShellProvider value={{ isPhone: false } as ShellUI}>
        <MessageMenuContext.Provider value={() => [{ kind: 'item', label: 'Reply', onSelect: () => undefined }]}>
          <MessageMarkdown text={text} />
        </MessageMenuContext.Provider>
      </ShellProvider>
    )
  )
})
afterEach(async () => act(async () => root.unmount()))

const button = (name: string, within: ParentNode = document) => Array.from(within.querySelectorAll<HTMLButtonElement>('button')).find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name)!
const press = (name: string, within?: ParentNode) => act(async () => button(name, within).click())
const names = (within: ParentNode = document) => Array.from(within.querySelectorAll('tbody tr')).map((row) => row.firstElementChild?.textContent)
const dialog = () => document.querySelector('[role=dialog]')

describe('a table’s card', () => {
  it('sorts by a column’s name, and copies as shown', async () => {
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma'])
    await press('Price')
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(document.querySelector('th[aria-sort=ascending]')?.textContent).toBe('Price')
    await press('Price')
    expect(names()).toEqual(['Gamma', 'Beta', 'Alpha'])
    await press('Copy Table')
    expect(written[0].split('\n')[2]).toBe('| Gamma | $100 |')
    expect(button('Copied')).toBeTruthy()
  })

  it('has its own menu, which ends with the message’s', async () => {
    await act(async () => document.querySelector('td')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })))
    expect(Array.from(document.querySelectorAll('[role=menuitem]')).map((item) => item.textContent)).toEqual(['Copy Table', 'Copy as CSV', 'Copy as Markdown', 'Expand', 'Reply'])
  })

  it('expands with its sort, and zooms in steps', async () => {
    await press('Name')
    await press('Expand')
    expect(names(dialog()!)).toEqual(['Alpha', 'Beta', 'Gamma'])
    await press('Zoom Out', dialog()!)
    await press('Zoom Out', dialog()!)
    expect(button('Zoom Out', dialog()!).disabled).toBe(true)
    await press('Close', dialog()!)
    expect(dialog()).toBeNull()
  })

  it('fades out before it goes, and opens again', async () => {
    // jsdom runs no animation: name one, as the stylesheet does, and end it by hand.
    const real = window.getComputedStyle.bind(window)
    const named = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const styles = real(element, pseudo)
      return new Proxy(styles, { get: (_, key) => (key === 'animationName' ? ((element as HTMLElement).dataset.state === 'closed' ? 'exit' : 'enter') : Reflect.get(styles, key)) })
    })
    await press('Expand')
    await press('Close', dialog()!)
    expect(dialog()?.getAttribute('data-state')).toBe('closed')
    const ended = (element: Element) => element.dispatchEvent(Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'exit' }))
    await act(async () => document.querySelectorAll('[data-state=closed]').forEach(ended))
    await act(async () => new Promise((done) => setTimeout(done, 5)))
    expect(dialog()).toBeNull()
    named.mockRestore()
    await press('Expand')
    expect(dialog()?.getAttribute('data-state')).toBe('open')
  })
})
