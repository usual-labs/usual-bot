// @vitest-environment jsdom
/** Settings › Labs › Nothing above the message box: where each thing goes instead. */
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { LinkState } from '@/gateway/linkStatus'
import { makeGoal } from '@/model/chat/goal'
import { Labs, labs } from '@/model/settings/labs'
import { nameOf, openPage, type Page } from './openPage'

afterEach(() =>
  act(() => {
    labs.setClearBox(false)
    labs.setLiveScreen(false)
    labs.setStatusPlace('row')
  })
)

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const one = (selector: string) => document.querySelector<HTMLElement>(selector)
const rows = () => all('[data-row]')
async function wait(page: Page, isSo: () => boolean) {
  for (let tries = 0; tries < 80 && !isSo(); tries++) await page.settle(25)
  expect(isSo()).toBe(true)
}
async function change(page: Page, id: string, run: (thread: ReturnType<NonNullable<Page['app']['active']>['thread']>) => void) {
  await act(async () => {
    const thread = page.app.active!.thread(id)
    run(thread)
    thread.update()
  })
}

it('is off until it’s turned on in Settings › Labs, and then the bars go at once', async () => {
  const page = await openPage('/g/{gateway}/c/ops')
  await wait(page, () => all('[data-composer-bar]').length > 0)
  expect(one('[data-slot=queued]') ?? one('[data-slot=running-button]')).toBeNull()
  await act(async () => labs.setClearBox(true))
  expect(all('[data-composer-bar]')).toHaveLength(0)
  expect(one('[data-slot=queued]')).not.toBeNull()
  expect(new Labs().clearBox).toBe(true)
})

describe('with nothing above the message box', () => {
  it('ends the chat with the queue, after what the Bot is doing', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => one('[data-slot=queued]') !== null)
    expect(rows().at(-1)!.contains(one('[data-slot=queued]'))).toBe(true)
    expect(rows().at(-2)!.contains(one('[data-slot=status-row]'))).toBe(true)
    expect(one('[data-slot=queued]')!.textContent).toContain('Queued · 2Sends after this reply')
    await act(async () => page.app.active!.thread('ops').enqueue('And db-3.'))
    await act(async () => page.app.active!.thread('ops').enqueue('And db-4.'))
    expect(page.has('Show 1 More')).toBe(true)
    expect(one('[data-slot=queued]')!.textContent).not.toContain('And db-4.')
    await page.press('Show 1 More')
    expect(one('[data-slot=queued]')!.textContent).toContain('And db-4.')
    await page.press('Remove')
    expect(one('[data-slot=queued]')!.textContent).not.toContain('Then check the same on db-2.')
  })

  it('says a stopped queue is paused, and Resume sends it', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/scout')
    await wait(page, () => page.has('Resume the queued messages'))
    expect(one('[data-slot=queued]')!.textContent).toContain('Queued · 2Paused')
  })

  it('lists what runs from the header, and a goal stopped there leaves a line with Continue', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => one('[data-slot=running-button]') !== null)
    expect(one('[data-slot=running-button]')!.textContent).toBe('3 running')
    await page.press('Show what’s running, 3')
    const list = () => one('[data-slot=popover-content]')
    expect(list()!.textContent).toContain('Free 20 GB on db-1')
    expect(list()!.textContent).toContain('Find unused volumes')
    await page.press('Stop the goal')
    expect(one('[data-slot=chat-end]')!.textContent).toContain('Goal stopped: Free 20 GB on db-1')
    expect(one('[data-slot=running-button]')!.textContent).toBe('2 running')
    await page.press('Continue the goal')
    expect(page.app.active!.thread('ops').goalPhase).toBe('working')
  })

  it('opens that list from the capsule too', async () => {
    labs.setClearBox(true)
    labs.setStatusPlace('capsule')
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => one('[data-slot=status-capsule] button[aria-expanded]') !== null)
    await act(async () => one('[data-slot=status-capsule] button[aria-expanded]')!.click())
    expect(one('[data-slot=popover-content]')!.textContent).toContain('Free 20 GB on db-1')
    expect(all('[data-composer-bar]')).toHaveLength(0)
  })

  it('keeps a done goal until the chat goes on', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/atlas')
    await change(page, 'atlas', (thread) => (thread.goal = makeGoal('Plan the launch', { status: 'done', turnsUsed: 2 })))
    expect(one('[data-slot=chat-end]')!.textContent).toContain('Goal done: Plan the launch')
    await change(page, 'atlas', (thread) => thread.state.beginTurn())
    await change(page, 'atlas', (thread) => (thread.state.isRunning = false))
    expect(one('[data-slot=chat-end]')?.textContent ?? '').not.toContain('Goal done')
  })

  it('has a side question and a Stop that failed in the chat', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/atlas')
    await change(page, 'atlas', (thread) => {
      thread.sideQuestions = [{ id: 'side', question: 'Which port does Postgres use?', answer: { kind: 'answered', text: '5432.' } }]
      thread.stopFailure = 'The gateway took too long to answer.'
    })
    expect(one('[data-slot=chat-end]')!.textContent).toContain('Which port does Postgres use?')
    expect(page.has('Retry Stop')).toBe(true)
    await page.press('Dismiss')
    expect(one('[data-slot=chat-end]')!.textContent).not.toContain('Which port')
  })

  it('has the plan limit once, by the chat list, for chats and rooms', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/tutor')
    const cards = () => all('aside section').filter((card) => nameOf(card) === '91% of weekly limit used')
    await wait(page, () => cards().length === 1)
    expect(cards()[0]!.textContent).toMatch(/Anthropic, for .+ more\. Resets/)
    expect(page.has('Switch Model')).toBe(false)
    await page.press('Hide this warning')
    expect(cards()).toHaveLength(0)
  })

  it('has a lost connection once, by the chat list, with Retry', async () => {
    labs.setClearBox(true)
    const page = await openPage('/g/{gateway}/c/atlas')
    const gateway = page.app.active!
    const offline = { ...gateway.linkState, kind: 'connecting', applies: true, isOnline: false, hasNetwork: true, problem: null, offlineSince: Date.now() - 60_000 } as unknown as LinkState
    await act(async () => {
      gateway.demoLink = offline
      ;(gateway as unknown as { changed(): void }).changed()
    })
    const cards = () => all('section').filter((card) => nameOf(card) === 'Can’t reach your gateway')
    await wait(page, () => cards().length === 1)
    expect(cards()[0]!.closest('aside')).not.toBeNull()
    expect(cards()[0]!.textContent).toContain('Chats are as last loaded.')
    await act(async () => {
      gateway.demoLink = { ...offline, kind: 'online', isOnline: true, offlineSince: null } as unknown as LinkState
      ;(gateway as unknown as { changed(): void }).changed()
    })
    expect(cards()).toHaveLength(0)
  })
})
