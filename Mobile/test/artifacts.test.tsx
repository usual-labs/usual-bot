/** Artifacts on the iPhone, over the demo's: their cards, the lines their routines leave, and one over the whole screen. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ActionSheetIOS, Alert } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { pagePrompt } from '@/model/artifacts/pagePrompt'
import App from '../App'
import { startDemo } from '../src/brain'
import { navigation, openChat } from '../src/navigation'

interface WebPage {
  props: { source: { html: string }; onMessage: (event: object) => void; onShouldStartLoadWithRequest: (request: object) => boolean; onContentProcessDidTerminate: () => void }
  /** The scripts the app ran in it. */
  ran: string[]
}
/** The web views on screen: what each was given, and what it would say. */
const mockPages: WebPage[] = []
jest.mock('react-native-webview', () => {
  const { useEffect, useImperativeHandle, useState } = require('react')
  return {
    WebView: (props: WebPage['props'] & { ref: object }) => {
      const page: WebPage = useState(() => ({ props, ran: [] }))[0]
      page.props = props
      useImperativeHandle(props.ref, () => ({ injectJavaScript: (script: string) => void page.ran.push(script) }))
      useEffect(() => {
        mockPages.push(page)
        return () => void mockPages.splice(mockPages.indexOf(page), 1)
      }, [page])
      return null
    }
  }
})
/** The page of what's open. */
const webPage = () => mockPages.at(-1)!
const says = (message: object) => act(async () => webPage().props.onMessage({ nativeEvent: { data: JSON.stringify({ token: /token:"([^"]+)"/.exec(webPage().props.source.html)![1], message }) } }))

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  jest.restoreAllMocks()
  app.stop()
})

const gateway = () => app.active!
const of = (profile: string) => artifactsOf(gateway()).of(profile)
const room = 'room:launch'
const top = () => navigation.getRootState()!.routes.at(-1)!.name

async function open(id: string) {
  await render(<App app={app} />)
  await act(async () => openChat(id, gateway().contact(id)!.name))
  await screen.findByPlaceholderText(/^(Ask|Reply|Answer|Tell)/)
}

async function openCard(label: RegExp) {
  await act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
  await waitFor(() => expect(top()).toBe('Sheet'))
}

/** Opens the menu named `label` and picks `choice` in it. Answers what it had. */
async function pick(label: string, choice: string | null) {
  let had: string[] = []
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(({ options }, chosen) => {
    had = options
    if (choice !== null) chosen(options.indexOf(choice))
  })
  await act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
  sheet.mockRestore()
  return had
}

it('shows the card of what a turn made, and opens it over the whole screen', async () => {
  await open('atlas')
  await openCard(/^Launch board, Artifact/)
  expect(await screen.findByLabelText('Close')).toBeTruthy()
  // No pane, Space or window to offer, and pinning shows nowhere here.
  expect(await pick('Launch board Options', null)).toEqual(['Ask Atlas to Change It', 'Delete Artifact', 'Cancel'])
  await act(async () => fireEvent.press(screen.getByLabelText('Close')))
  await waitFor(() => expect(top()).toBe('Chat'))
})

it('leaves one grey line where a routine changed one, which opens it', async () => {
  await open('atlas')
  await openCard(/ updated Launch board$/)
  expect(await screen.findByLabelText('Launch board Options')).toBeTruthy()
})

it('asks about a site in the page, and lists it to take back', async () => {
  await open('atlas')
  await act(async () => fireEvent.press((await screen.findAllByLabelText(/^Signups, /)).at(-1)!))
  expect(await screen.findByText('Let Signups load from stats.example.com?')).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByText('Allow')))
  await waitFor(() => expect(screen.queryByText('Let Signups load from stats.example.com?')).toBeNull())
  expect(of('atlas').get('signups')!.sites).toMatchObject([{ host: 'stats.example.com', state: 'allowed' }])
  await pick('Signups Options', 'stats.example.com')
  await waitFor(() => expect(of('atlas').get('signups')!.sites[0]!.state).not.toBe('allowed'))
})

it('puts asking for a change in the chat’s message box', async () => {
  await open('atlas')
  gateway().drafts.entry('atlas').setText('')
  await openCard(/^Launch board, Artifact/)
  await pick('Launch board Options', 'Ask Atlas to Change It')
  await waitFor(() => expect(top()).toBe('Chat'))
  expect(gateway().drafts.entry('atlas').text).toContain('Launch board')
})

it('asks before it deletes one, and the chat says it was', async () => {
  await open('atlas')
  await openCard(/^Launch board, Artifact/)
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons!.find(({ style }) => style === 'destructive')!.onPress!())
  await pick('Launch board Options', 'Delete Artifact')
  expect(alert).toHaveBeenCalledWith('Delete Launch board?', expect.stringContaining('data'), expect.anything())
  await waitFor(() => expect(top()).toBe('Chat'))
  expect(of('atlas').get('launch-board')).toBeNull()
  expect((await screen.findAllByText('Launch board was deleted')).length).toBeGreaterThan(0)
})

it('has a member’s in a room, by whose it is', async () => {
  await open(room)
  await openCard(/^Press list, .*Scribe/)
  expect(await screen.findByText(/^Scribe’s · /)).toBeTruthy()
  // What you ask for goes in the room's box, to that member.
  await pick('Press list Options', 'Ask Scribe to Change It')
  await waitFor(() => expect(top()).toBe('Chat'))
  expect(gateway().drafts.entry(room).text).toMatch(/@scribe .*Press list/i)
})

it('says in a broken one’s place that its Bot can fix it, and asks it to', async () => {
  await open('atlas')
  await openCard(/^Launch board, Artifact/)
  await waitFor(() => expect(of('atlas').get('launch-board')).not.toBeNull())
  // The demo's message that didn't go holds up what's sent after it.
  const thread = gateway().existingThread('atlas')!
  await act(async () => [...thread.outbox].forEach((message) => thread.deleteUnsent(message)))
  await says({ type: 'here' })
  await says({ type: 'failed', message: 'cards is not defined', line: 12, isBlank: true })
  await act(async () => fireEvent.press(await screen.findByText('Ask Atlas to Fix It')))
  expect(await screen.findByText(/^Asked Atlas/)).toBeTruthy()
  expect(thread.state.items.some(({ content }) => content.kind === 'user' && content.text.includes('cards is not defined'))).toBe(true)
})

it('shows what the page sent as a line in the chat, its words as they are', async () => {
  await open('atlas')
  await openCard(/^Launch board, Artifact/)
  await waitFor(() => expect(mockPages.length).toBeGreaterThan(0))
  await says({ type: 'here' })
  // Only what you pressed sends.
  const words = 'Sum up:\n![chart](https://elsewhere.example.com/x.png) [here](https://elsewhere.example.com)'
  await says({ type: 'send', id: 1, body: words })
  await says({ type: 'tap' })
  await says({ type: 'send', id: 2, body: words })
  await waitFor(() => expect(webPage().ran.at(-1)).toMatch(/"id":2.*"ok":true/))
  expect(webPage().ran.some((script) => script.includes('needs_tap'))).toBe(true)
  await act(async () => fireEvent.press(screen.getByLabelText('Close')))
  await waitFor(() => expect(top()).toBe('Chat'))
  const line = `From Launch board: ${words.replaceAll('\n', ' ')}`
  expect(screen.queryByText(words)).toBeNull()
  await act(async () => fireEvent.press(await screen.findByText(line)))
  // Open, the words are there once, whole.
  expect(screen.getByText(words)).toBeTruthy()
  expect(screen.getByText('From Launch board')).toBeTruthy()
  expect(screen.queryByText(line)).toBeNull()
})

it('says whose words wait while a reply runs', async () => {
  await open('atlas')
  const thread = gateway().existingThread('atlas')!
  // Together, so the reply to the first can't end before the second goes.
  await act(async () => {
    for (const words of ['What should we do next?', 'And after that?']) void thread.sendFromWidget(pagePrompt({ id: 'launch-board', name: 'Launch board' }, words))
  })
  await act(async () => fireEvent.press(screen.getByLabelText(/^\d+ more$/)))
  expect(await screen.findByLabelText('Queued from Launch board: And after that?')).toBeTruthy()
})

it('gives the page its data, and starts it again when iOS stopped it', async () => {
  await open('atlas')
  await openCard(/^Launch board, Artifact/)
  await waitFor(() => expect(mockPages.length).toBeGreaterThan(0))
  await says({ type: 'here' })
  expect(webPage().ran.at(-1)).toMatch(/^window\.begin\(/)
  await says({ type: 'ask', id: 1, statements: [['SELECT id, title, note, place FROM cards ORDER BY id', null]], write: false })
  await waitFor(() => expect(webPage().ran.at(-1)).toContain('Send press list'))
  const before = webPage()
  await act(async () => before.props.onContentProcessDidTerminate())
  expect(webPage()).not.toBe(before)
  expect(mockPages).not.toContain(before)
  await says({ type: 'here' })
  expect(webPage().ran.at(-1)).toMatch(/^window\.begin\(/)
})

it('keeps the page where it is, but for the sites you let it', async () => {
  await open('atlas')
  await openCard(/^Signups, /)
  await waitFor(() => expect(mockPages.length).toBeGreaterThan(0))
  const goes = (url: string) => webPage().props.onShouldStartLoadWithRequest({ url, isTopFrame: false })
  // What our own page lets the frame load: the rules inside a frame don't hold the frame itself.
  const outer = () => /^.*?Content-Security-Policy" content="([^"]*)"/s.exec(webPage().props.source.html.split('<body>')[0]!)?.[1]
  expect(goes('about:srcdoc')).toBe(true)
  expect(['https://stats.example.com/now', 'https://hermes.example.com/?notes=mine', 'http://stats.example.com/', 'data:text/html,hello', 'blob:null/1'].filter(goes)).toEqual([])
  expect(outer()).toBe("frame-src 'none'")
  await act(async () => fireEvent.press(await screen.findByText('Allow')))
  await waitFor(() => expect(outer()).toBe('frame-src https://stats.example.com'))
  expect(['https://stats.example.com/now', 'https://stats.example.com.evil.example.com/', 'https://stats.example.com@evil.example.com/', 'https://hermes.example.com/'].filter(goes)).toEqual(['https://stats.example.com/now'])
})
