import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { State } from 'react-native-gesture-handler'
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { lineOf } from '../src/Lines'
import { chatRows } from '../src/rows'

describe('the web client’s logic on the phone', () => {
  it('has the demo’s Bots, and their long chats once those have loaded', async () => {
    const app = startDemo()
    const gateway = app.active!
    expect(gateway.orderedContacts.filter((contact) => contact.kind === 'agent').map((contact) => contact.name)).toEqual(expect.arrayContaining(['Forge', 'Atlas', 'Ops', 'Scribe', 'Tutor']))
    const forge = gateway.thread('forge')
    const before = chatRows(forge).length
    await waitFor(() => expect(chatRows(forge).length).toBeGreaterThan(before + 50))
    app.stop()
  })
})

describe('the phone’s screens', () => {
  let app: AppModel
  beforeEach(() => {
    app = startDemo()
  })
  afterEach(() => app.stop())

  const openChat = async (name: string) => {
    await render(<App app={app} />)
    // The demo's Tutor is snoozed.
    if (name === 'Tutor') await fireEvent.press(await screen.findByLabelText('Snoozed, Folded'))
    await fireEvent.press(await screen.findByText(name))
    // The demo's Atlas has a quote waiting.
    return screen.findByPlaceholderText(name === 'Atlas' ? 'Reply…' : `Message ${name}`)
  }
  const send = async (box: Awaited<ReturnType<typeof openChat>>, text: string) => {
    await fireEvent.changeText(box, text)
    await fireEvent.press(screen.getByLabelText('Send'))
  }

  it('opens a chat from the list, sends, and stops the reply', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the trial working?')
    expect(screen.getByText('Is the trial working?')).toBeTruthy()

    // It works while you may write too: words in the box turn Stop back into Send.
    expect(screen.getByLabelText('Stop')).toBeTruthy()
    await fireEvent.changeText(box, 'And')
    expect(screen.getByLabelText('Send')).toBeTruthy()
    await fireEvent.changeText(box, '')
    await fireEvent.press(screen.getByLabelText('Stop'))
    expect(await screen.findByLabelText('Send')).toBeTruthy()
  })

  it('shows the whole reply, once', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the trial working?')
    await waitFor(() => expect(screen.queryByLabelText('Stop')).toBeNull(), { timeout: 15_000 })
    const last = app.active!.thread('tutor').state.items.findLast((item) => item.content.kind === 'assistant')
    expect(screen.getAllByText((last!.content as { text: string }).text)).toHaveLength(1)
  }, 20_000)

  it('shows a message that waits behind one that wasn’t sent', async () => {
    const box = await openChat('Atlas')
    expect(screen.getByText(/^Not sent\./)).toBeTruthy()
    await send(box, 'Mine waits')
    // Under the answer that waited with its quote.
    expect(screen.getByText(/^How sure are you about this\?\s+Mine waits$/)).toBeTruthy()
    expect(screen.getByText('Waiting for the message above to send')).toBeTruthy()
  })

  /** Swipes the chat's newest message to `x`, and lets go. */
  const swipe = async (x: number) => {
    await act(async () => {
      fireGestureHandler(getByGestureTestId('reply'), [{ state: State.BEGAN }, { state: State.ACTIVE, translationX: 0 }, { state: State.ACTIVE, translationX: x }, { state: State.END, translationX: x }])
      await Promise.resolve()
    })
  }

  it('replies to a message you swipe far enough, and shows what it quotes', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the trial working?')
    await waitFor(() => expect(screen.queryByLabelText('Stop')).toBeNull(), { timeout: 15_000 })
    const draft = app.active!.drafts.entry('tutor')

    await swipe(40)
    expect(draft.quotes).toEqual([])
    await swipe(90)
    expect(draft.quotes).toHaveLength(1)
    const [{ author, excerpt }] = draft.quotes
    expect(screen.getByText(`${author}: ${excerpt}`)).toBeTruthy()

    // The same one again is still one, and the box says it's a reply.
    await swipe(90)
    expect(draft.quotes).toHaveLength(1)
    const reply = screen.getByPlaceholderText('Reply…')
    await send(reply, 'Good')
    expect(draft.quotes).toEqual([])
    const sent = app.active!.thread('tutor').state.items.findLast((item) => item.content.kind === 'user')
    expect(sent!.content).toMatchObject({ text: `> ${author}: ${excerpt}\n\nGood` })
    // In the chat the quote is its own line, not a `>` in your words.
    expect(screen.getByText('Good')).toBeTruthy()
    expect(screen.queryByText(/^> /)).toBeNull()
  }, 20_000)

  it('drops a quote you don’t want', async () => {
    await openChat('Tutor')
    await swipe(90)
    const [{ author }] = app.active!.drafts.entry('tutor').quotes
    await fireEvent.press(screen.getByLabelText(`Don’t reply to ${author}`))
    expect(app.active!.drafts.entry('tutor').quotes).toEqual([])
    expect(screen.getByPlaceholderText('Message Tutor')).toBeTruthy()
  })
})

it('has a drawing for every kind of line the demo’s chats hold', () => {
  const app = startDemo()
  const gateway = app.active!
  const drawn = new Set(['user', 'assistant', 'notice', 'output', 'routine', 'background'])
  const missing = gateway.contacts
    .filter((contact) => contact.kind === 'agent')
    .flatMap((contact) => chatRows(gateway.thread(contact.id)))
    .flatMap((row) => (row.kind === 'item' && !drawn.has(row.item.content.kind) && lineOf(row.item.content, (handle) => handle) === null ? [row.item.content.kind] : []))
  expect(missing).toEqual([])
  app.stop()
})
