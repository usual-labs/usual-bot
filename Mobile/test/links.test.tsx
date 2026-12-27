import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { AppModel } from '@/model/AppModel'
import { Linking } from 'react-native'
import App from '../App'
import { startDemo } from '../src/brain'
import { openLink as tapLink } from '../src/chat/linkLook'
import { withAppLinks } from '../src/chat/Words'
import { openLink } from '../src/links'
import { chatLinkText, linkTag, readLink } from '../src/linkText'
import { chatOnScreen, navigation } from '../src/navigation'

describe('what a link asks for', () => {
  it('reads each kind, and nothing it doesn’t know', () => {
    expect(readLink('usualbottrial://chat/forge?gateway=abc&message=10&text=Hi%20there')).toMatchObject({ kind: 'chat', chat: 'forge', gateway: 'abc', text: 'Hi there' })
    expect(readLink('usualbot://chat/r%3A1')).toMatchObject({ kind: 'chat', chat: 'r:1', text: null, gateway: null })
    // Shortcuts name the chat in the query.
    expect(readLink('usualbottrial://chat?chat=forge')).toMatchObject({ kind: 'chat', chat: 'forge' })
    expect(readLink('usualbottrial://new')).toEqual({ kind: 'new' })
    expect(readLink('usualbottrial://waiting')).toEqual({ kind: 'waiting' })
    expect(readLink('usualbottrial://setup?address=https%3A%2F%2Fhermes.example.com&name=Home')).toEqual({ kind: 'setup', address: 'https://hermes.example.com', name: 'Home' })
    for (const other of ['usualbottrial://setup', 'usualbottrial://chat', 'usualbottrial://else', 'https://chat/forge', 'not a link']) expect(readLink(other)).toBeNull()
  })

  it('is found in a reply’s words, and opens here', () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue()
    expect(withAppLinks('See usualbot://chat/forge. Not `usualbot://new`, [this](usualbot://waiting) or usualbot://else')).toBe('See <usualbot://chat/forge>. Not `usualbot://new`, [this](usualbot://waiting) or usualbot://else')
    tapLink('usualbot://chat/forge')
    expect(open).toHaveBeenCalledWith('usualbottrial://chat/forge')
    open.mockRestore()
  })

  it('reads back the link it writes, and puts at most so much in the box', () => {
    const link = chatLinkText('a bot/1', { gateway: 'tag', text: 'Two\nlines & more' })
    expect(readLink(link)).toMatchObject({ chat: 'a bot/1', gateway: 'tag', text: 'Two\nlines & more' })
    expect(readLink(chatLinkText('forge', { text: 'x'.repeat(20_000) }))).toMatchObject({ text: 'x'.repeat(10_000) })
  })

  it('names a gateway the same on every device, without its address', async () => {
    // As Swift's `GatewayAddress.linkTag` has it.
    const tag = '7bde8801e9d5'
    expect(await linkTag('https://hermes.example.com')).toBe(tag)
    expect(await linkTag('https://HERMES.example.com/')).toBe(tag)
    expect(await linkTag('http://100.101.102.103:9119')).not.toBe(tag)
  })
})

describe('where a link goes', () => {
  let app: AppModel
  beforeEach(async () => {
    app = startDemo()
    await render(<App app={app} />)
    await screen.findByText('Forge')
  })
  afterEach(() => app.stop())
  const open = (link: string) => act(() => openLink(app, link))

  it('opens the chat with its text in the box, unsent and only once', async () => {
    await open(chatLinkText('forge', { text: 'Check the build' }))
    await waitFor(() => expect(chatOnScreen()).toBe('forge'))
    await open(chatLinkText('forge', { text: 'Check the build' }))
    expect(app.active!.drafts.text('forge')).toBe('Check the build')
    expect(app.active!.existingThread('forge')?.state.items.some(({ content }) => content.kind === 'user' && content.text === 'Check the build') ?? false).toBe(false)
  })

  it('asks who to write to, and opens what you pick', async () => {
    await open('usualbottrial://new')
    expect(await screen.findByText('Choose a Bot or room.')).toBeTruthy()
    const { name, id } = app.active!.sidebarContacts.find((contact) => contact.kind === 'agent' && contact.snoozedUntil === undefined)!
    await fireEvent.press(screen.getAllByText(name).at(-1)!)
    await waitFor(() => expect(chatOnScreen()).toBe(id))
  })

  it('says so when the chat isn’t there', async () => {
    await open(chatLinkText('room:gone', {}))
    expect(await screen.findByText('This room isn’t on this gateway anymore.')).toBeTruthy()
    await fireEvent.press(screen.getByText('Show Chats'))
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'))
  })

  it('shows what waits on you', async () => {
    await open('usualbottrial://waiting')
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).not.toBe('Chats'))
    expect((await screen.findAllByText('Allow Once')).length).toBeGreaterThan(0)
  })

  it('goes where the shared logic asks: a message drafted for the main Bot', async () => {
    await act(async () => app.active!.requestChat('ops'))
    await waitFor(() => expect(chatOnScreen()).toBe('ops'))
    expect(app.active!.requestedContactId).toBeNull()
  })
})
