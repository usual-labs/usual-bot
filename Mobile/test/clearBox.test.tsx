/** Settings › Labs › Nothing above the message box: where each thing goes instead. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { LinkState } from '@/gateway/linkStatus'
import type { AppModel } from '@/model/AppModel'
import { makeGoal } from '@/model/chat/goal'
import { labs } from '@/model/settings/labs'
import App from '../App'
import { startDemo } from '../src/brain'
import { navigation, openChat } from '../src/navigation'
import { openSettings } from '../src/settings/Settings'

let app: AppModel
beforeEach(() => {
  app = startDemo()
  labs.setClearBox(true)
})
afterEach(() => {
  labs.setClearBox(false)
  labs.setStatusPlace('row')
  app.stop()
})

async function open(id: string) {
  await render(<App app={app} />)
  await act(async () => openChat(id, app.active!.contact(id)!.name))
  await screen.findByHintText('Shows routines and details')
}
const thread = (id: string) => app.active!.thread(id)

it('is off until you turn it on in Settings › Labs, and the bars are there until then', async () => {
  labs.setClearBox(false)
  await open('ops')
  expect(await screen.findByLabelText(/^\d more$/)).toBeTruthy()
  expect(screen.queryByTestId('queued')).toBeNull()
  expect(screen.queryByLabelText(/^Show what’s running/)).toBeNull()
  await act(async () => openSettings(() => {}))
  await act(async () => fireEvent.press((await screen.findAllByText('Labs')).at(-1)!))
  await act(async () => fireEvent(await screen.findByLabelText(/^Nothing above the message box/), 'valueChange', true))
  expect(labs.clearBox).toBe(true)
  // The chat is under Settings.
  const hidden = { includeHiddenElements: true }
  expect(await screen.findByTestId('queued', hidden)).toBeTruthy()
  expect(screen.queryByLabelText(/^\d more$/, hidden)).toBeNull()
})

it('has the queue at the end of the chat, each message with what you can do to it', async () => {
  await open('ops')
  expect(await screen.findByText(/Queued · 2/)).toBeTruthy()
  expect(screen.getByText('retention-policy.md')).toBeTruthy()
  await act(async () => fireEvent.press(screen.getAllByLabelText('Remove')[0]!))
  await waitFor(() => expect(screen.getByText(/Queued · 1/)).toBeTruthy())
  expect(screen.queryByLabelText(/^Queued message: Then check/)).toBeNull()
})

it('says a stopped queue is paused, with Resume', async () => {
  await open('scout')
  expect(await screen.findByText(/Paused/)).toBeTruthy()
  expect(screen.getByLabelText('Resume the queued messages')).toBeTruthy()
})

it('lists what runs from one button in the chat’s top, and stops the goal there', async () => {
  await open('ops')
  await act(async () => fireEvent.press(await screen.findByLabelText('Show what’s running, 3')))
  expect(navigation.getRootState()!.routes.at(-1)!.name).toBe('Sheet')
  expect(await screen.findByText('Find unused volumes')).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByLabelText(/^Stop the goal/)))
  expect(thread('ops').goalPhase).toBe('stopped')
  // It's a line in the chat now, with the way to go on.
  expect(await screen.findByText(/^Goal stopped: Free 20 GB/, { includeHiddenElements: true })).toBeTruthy()
  expect(screen.getByLabelText('Continue the goal', { includeHiddenElements: true })).toBeTruthy()
})

it('opens the same list from the capsule', async () => {
  labs.setStatusPlace('capsule')
  await open('ops')
  await act(async () => fireEvent.press(await screen.findByHintText('Shows the goal')))
  expect(navigation.getRootState()!.routes.at(-1)!.name).toBe('Sheet')
})

it('puts away a done goal once the chat goes on', async () => {
  await open('atlas')
  await act(async () => {
    thread('atlas').goal = makeGoal('Plan the launch', { status: 'done', turnsUsed: 2 })
    thread('atlas').update()
  })
  expect(await screen.findByText('Goal done: Plan the launch')).toBeTruthy()
  await act(async () => {
    thread('atlas').state.beginTurn()
    thread('atlas').update()
  })
  await act(async () => {
    thread('atlas').state.isRunning = false
    thread('atlas').update()
  })
  expect(screen.queryByText('Goal done: Plan the launch')).toBeNull()
})

it('has a side question and a Stop that failed in the chat', async () => {
  await open('atlas')
  await act(async () => {
    const atlas = thread('atlas')
    atlas.sideQuestions = [{ id: 'side', question: 'Which port does Postgres use?', answer: { kind: 'answered', text: '5432.' } }]
    atlas.stopFailure = 'The gateway took too long to answer.'
    atlas.update()
  })
  expect(await screen.findByText('Which port does Postgres use?')).toBeTruthy()
  expect(screen.getByLabelText('Retry Stop')).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByLabelText('Dismiss the side question')))
  expect(screen.queryByText('Which port does Postgres use?')).toBeNull()
})

it('has the plan limit over the chats, once for every Bot on it', async () => {
  await render(<App app={app} />)
  expect(await screen.findByText(/^91% of weekly limit used$/)).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByLabelText('Hide this warning')))
  expect(screen.queryByText(/^91% of weekly limit used$/)).toBeNull()
})

it('has a lost connection over the chats, and a mark in a chat that opens the same', async () => {
  await render(<App app={app} />)
  const gateway = app.active!
  await act(async () => {
    gateway.demoLink = { ...gateway.linkState, kind: 'connecting', applies: true, isOnline: false, hasNetwork: true, problem: null, offlineSince: Date.now() - 60_000 } as unknown as LinkState
    ;(gateway as unknown as { changed(): void }).changed()
  })
  // Ten seconds of it here first.
  expect(await screen.findByText('Can’t reach your gateway', {}, { timeout: 14_000 })).toBeTruthy()
  await act(async () => openChat('atlas', 'Atlas'))
  await act(async () => fireEvent.press(await screen.findByLabelText('Can’t reach your gateway', {}, { timeout: 14_000 })))
  expect(navigation.getRootState()!.routes.at(-1)!.name).toBe('Sheet')
}, 40_000)
