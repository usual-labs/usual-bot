/** What's yours at the end of a chat: a picture shared from another app while it goes, and pictures sent together. */
import '../src/phone/globals'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { SharedItem } from '../modules/share-box'
import App from '../App'
import { startDemo } from '../src/brain'
import { attached } from '../src/composer/attached'
import { openChat } from '../src/navigation'
import { takeShared } from '../src/shared'

const mockShared: SharedItem[] = []
jest.mock('../modules/share-box', () => ({ native: { keepBots: async () => false, take: async () => mockShared.splice(0) } }))
const mockAlert = jest.fn()
jest.mock('react-native/Libraries/Alert/Alert', () => ({ __esModule: true, default: { alert: (...given: unknown[]) => mockAlert(...given) } }))

let app: AppModel
beforeEach(async () => {
  app = startDemo()
  mockAlert.mockClear()
  await render(<App app={app} />)
  await screen.findByLabelText(/^Waiting on you/)
})
afterEach(() => {
  jest.useRealTimers()
  app.stop()
})

const share = (text: string, ...names: string[]) => {
  mockShared.push({ id: text, gateway: app.active!.id, chat: 'tutor', name: 'Tutor', text, files: names.map((name) => ({ uri: `/shared/${name}`, name })), lost: 0, opened: 1, sent: 2, memoryMB: 40 })
  return takeShared(app)
}
/** The chat is there and the gateway isn't, as when the share sheet has just started the app. */
async function whileAway() {
  await act(async () => openChat('tutor', 'Tutor'))
  const box = await screen.findByPlaceholderText('Ask Tutor')
  const thread = app.active!.thread('tutor')
  const session = thread.sessionId
  const set = (id: string | null) =>
    act(async () => {
      thread.sessionId = id
      thread.update()
    })
  await set(null)
  return { thread, box, comeBack: () => set(session) }
}

it('shows what you shared as yours until it’s sent, and leaves the message box alone', async () => {
  const { thread, box, comeBack } = await whileAway()
  await act(async () => app.active!.drafts.setText('tutor', 'Half a thought'))
  let going!: Promise<void>
  await act(async () => void (going = share('Look at this', 'tide.jpg')))
  expect(screen.getByLabelText('Queued until you’re connected. Look at this')).toBeTruthy()
  expect(screen.getByLabelText('Picture tide.jpg', { includeHiddenElements: true })).toBeTruthy()
  expect(attached.of('tutor')).toEqual([])
  expect(box.props.value).toBe('Half a thought')

  await comeBack()
  await act(async () => going)
  // Once: the chat's own, with what was on its way gone.
  expect(screen.getAllByText('Look at this')).toHaveLength(1)
  expect(screen.queryByLabelText(/^(Queued|Sending)/)).toBeNull()
  expect(thread.state.items.flatMap(({ content }) => (content.kind === 'user' ? [content.text] : [])).at(-1)).toContain('tide.jpg')
  expect(attached.of('tutor')).toEqual([])
  expect(box.props.value).toBe('Half a thought')
  expect(mockAlert).not.toHaveBeenCalled()
})

it('puts it in the message box, and says so, when the gateway stays away', async () => {
  const { thread, box } = await whileAway()
  jest.useFakeTimers()
  let going!: Promise<void>
  await act(async () => void (going = share('Look at this', 'tide.jpg')))
  await act(async () => jest.advanceTimersByTimeAsync(26_000))
  await act(async () => going)
  expect(mockAlert).toHaveBeenCalledWith('Not sent to Tutor', expect.stringContaining('message box'))
  expect(attached.of('tutor').map(({ name }) => name)).toEqual(['tide.jpg'])
  expect(box.props.value).toBe('Look at this')
  expect(screen.queryByLabelText(/^Queued/)).toBeNull()
  expect(thread.state.items.some(({ content }) => content.kind === 'user' && content.text.includes('tide.jpg'))).toBe(false)
  attached.remove('tutor', new Set(attached.of('tutor').map(({ id }) => id)))
})

it('has pictures you sent together at your side', async () => {
  await act(async () => openChat('tutor', 'Tutor'))
  await screen.findByPlaceholderText('Ask Tutor')
  await act(async () => share('', 'one.jpg', 'two.jpg'))
  const pile = await screen.findByLabelText('2 pictures')
  expect(StyleSheet.flatten(pile.props.style)).toMatchObject({ alignSelf: 'flex-end' })
})

it('shows a reply once it’s whole', async () => {
  await act(async () => openChat('tutor', 'Tutor'))
  await screen.findByPlaceholderText('Ask Tutor')
  const thread = app.active!.thread('tutor')
  await act(async () => thread.send('Is the backup working?'))
  await waitFor(() => expect(thread.state.draft).not.toBe(''), { timeout: 10_000, interval: 5 })
  const part = thread.state.draft.trim()
  expect(screen.queryByText(part, { exact: false })).toBeNull()
  await waitFor(() => expect(thread.state.isRunning).toBe(false), { timeout: 15_000 })
  expect(await screen.findByText(part, { exact: false })).toBeTruthy()
}, 30_000)
