import '../src/phone/globals'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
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
    await fireEvent.press(await screen.findByText(name))
    return screen.findByPlaceholderText(`Message ${name}`)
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
    expect(screen.getByText('Mine waits')).toBeTruthy()
    expect(screen.getByText('Waiting for the message above to send')).toBeTruthy()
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
