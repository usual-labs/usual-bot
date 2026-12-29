import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { State } from 'react-native-gesture-handler'
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import type { AppModel } from '@/model/AppModel'
import { ThreadState } from '@/model/chat/threadState'
import App from '../App'
import { startDemo } from '../src/brain'
import { wholeChat } from '../src/chat/rows'
import { attached, pastedText } from '../src/composer/attached'

describe('the brain on the phone', () => {
  it('has the demo’s Bots, and their long chats once those have loaded', async () => {
    const app = startDemo()
    const gateway = app.active!
    expect(gateway.orderedContacts.filter((contact) => contact.kind === 'agent').map((contact) => contact.name)).toEqual(expect.arrayContaining(['Forge', 'Atlas', 'Ops', 'Scribe', 'Tutor']))
    const forge = gateway.thread('forge')
    const before = wholeChat(forge).length
    await waitFor(() => expect(wholeChat(forge).length).toBeGreaterThan(before + 50))
    app.stop()
  })
})

describe('the phone’s chats', () => {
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
    return screen.findByPlaceholderText(name === 'Atlas' ? 'Reply' : `Ask ${name}`)
  }
  type Box = Awaited<ReturnType<typeof openChat>>
  const send = async (box: Box, text: string) => {
    await fireEvent.changeText(box, text)
    await fireEvent.press(screen.getByLabelText('Send'))
  }
  const replied = () => waitFor(() => expect(screen.queryByLabelText('Stop Tutor')).toBeNull(), { timeout: 15_000 })

  it('opens a chat from the list, sends, and stops the reply', async () => {
    const box = await openChat('Tutor')
    // Empty, it has the mic alone.
    expect(screen.getByLabelText('Dictate')).toBeTruthy()
    expect(screen.queryByLabelText('Send')).toBeNull()
    await send(box, 'Is the backup working?')
    expect(screen.getByText('Is the backup working?')).toBeTruthy()

    // While it works, words steer it or wait for its end; without any the button stops it.
    expect(screen.getByLabelText('Stop Tutor')).toBeTruthy()
    await fireEvent.changeText(box, 'And')
    expect(screen.getByLabelText('Send')).toBeTruthy()
    expect(screen.getByLabelText('Queue')).toBeTruthy()
    await fireEvent.changeText(box, '')
    await fireEvent.press(screen.getByLabelText('Stop Tutor'))
    await waitFor(() => expect(screen.queryByLabelText('Stop Tutor')).toBeNull())
    expect(screen.queryByLabelText('Send')).toBeNull()
  })

  it('says a background task failed when the Bot didn’t, and nothing once it has', async () => {
    await openChat('Tutor')
    const thread = app.active!.thread('tutor')
    const notice = '[IMPORTANT: Background process proc_a failed (exit code 1).\nCommand: ./verify.sh\nOutput:\nno space left]'
    const show = (reply: string[]) =>
      act(async () => thread.showDemoChat(ThreadState.fromHistory([{ role: 'user', text: 'Check the backup', reactions: [] }, { role: 'user', text: notice, displayKind: 'process_complete', reactions: [] }, ...reply.map((text) => ({ role: 'assistant', text, reactions: [] }))], false)))
    await show([])
    expect(screen.getByText('A background task failed')).toBeTruthy()
    expect(screen.queryByText(/verify\.sh/)).toBeNull()
    await show(['The disk is full, so the check stopped.'])
    expect(screen.queryByText('A background task failed')).toBeNull()
  })

  it('opens a long reply’s time onto what it did, by kind', async () => {
    await openChat('Atlas')
    await fireEvent.press((await screen.findAllByLabelText(/^(Worked for|After a background task)/)).at(-1)!)
    const [kind] = await screen.findAllByText(/^(Read|Searched|Ran|Edited|Browsed|Used) /)
    expect(kind).toBeTruthy()
  })

  it('shows the whole reply, once', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the backup working?')
    await replied()
    const last = app.active!.thread('tutor').state.items.findLast((item) => item.content.kind === 'assistant')
    expect(screen.getAllByText((last!.content as { text: string }).text)).toHaveLength(1)
  }, 20_000)

  it('queues what you write while a reply runs, and gives it back to change', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the backup working?')
    await fireEvent.changeText(box, 'For later')
    await fireEvent.press(screen.getByLabelText('Queue'))
    expect(screen.getByLabelText('Queued message: For later')).toBeTruthy()
    expect(box.props.value).toBe('')
    await fireEvent.press(screen.getByLabelText('Edit'))
    expect(screen.queryByLabelText('Queued message: For later')).toBeNull()
    expect(screen.getByPlaceholderText(/^Tell Tutor/).props.value).toBe('For later')
  })

  it('shows a message that waits behind one that wasn’t sent', async () => {
    const box = await openChat('Atlas')
    expect(screen.getByText(/^Not sent\./)).toBeTruthy()
    await send(box, 'Mine waits')
    // Under the answer that waited with its quote.
    expect(screen.getByText(/^How sure are you about this\?\s+Mine waits$/)).toBeTruthy()
    expect(screen.getByText('Queued behind the message above')).toBeTruthy()
  })

  it('sends a long paste as text while a reply runs, and drops it from the box', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the backup working?')
    await act(async () => attached.add('tutor', [pastedText('A log line\n'.repeat(3))]))
    await send(box, 'What does this say?')
    await waitFor(() => expect(attached.of('tutor')).toEqual([]))
    const said = app.active!.thread('tutor').state.items.flatMap(({ content }) => (content.kind === 'user' ? [content.text] : []))
    expect(said.at(-1)).toContain('A log line')
  })

  /** Swipes the chat's newest message to `x`, and lets go. */
  const swipe = async (x: number, velocityX = 0) => {
    await act(async () => {
      fireGestureHandler(getByGestureTestId('reply'), [{ state: State.BEGAN }, { state: State.ACTIVE, translationX: 0 }, { state: State.ACTIVE, translationX: x }, { state: State.END, translationX: x, velocityX }])
      await Promise.resolve()
    })
  }

  it('replies to a message you swipe far enough, and shows what it quotes', async () => {
    const box = await openChat('Tutor')
    await send(box, 'Is the backup working?')
    await replied()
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
    const reply = screen.getByPlaceholderText('Reply')
    await send(reply, 'Good')
    expect(draft.quotes).toEqual([])
    const sent = app.active!.thread('tutor').state.items.findLast((item) => item.content.kind === 'user')
    expect(sent!.content).toMatchObject({ text: `> ${author}: ${excerpt}\n\nGood` })
    // In the chat the quote is its own line, not a `>` in your words.
    expect(screen.getByText('Good')).toBeTruthy()
    expect(screen.queryByText(/^> /)).toBeNull()
  }, 20_000)

  it('opens the Bot’s page with a flick to the left, and only slides when pulled there', async () => {
    await openChat('Tutor')
    await swipe(-60, -200)
    expect(screen.queryByText('This Chat')).toBeNull()
    await swipe(-60, -900)
    expect(await screen.findByText('This Chat')).toBeTruthy()
  })

  it('drops a quote you don’t want', async () => {
    await openChat('Tutor')
    await swipe(90)
    const [{ author }] = app.active!.drafts.entry('tutor').quotes
    await fireEvent.press(screen.getByLabelText(`Don’t reply to ${author}`))
    expect(app.active!.drafts.entry('tutor').quotes).toEqual([])
    expect(screen.getByPlaceholderText('Ask Tutor')).toBeTruthy()
  })
})
