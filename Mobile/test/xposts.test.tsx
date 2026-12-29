import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Linking } from 'react-native'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { demoXPostAddress } from '@/model/chat/xPost'
import { XPosts } from '../src/chat/XPosts'
import { Files, type FileSource } from '../src/files/source'

const source = (given: Partial<FileSource>): FileSource => ({ gatewayId: 'one', isDemo: false, isOnline: true, profile: 'forge', sessionId: null, openPicture: () => {}, openPile: () => {}, ...given })
const show = (text: string, given: Partial<FileSource> = {}) =>
  render(
    <Files.Provider value={source(given)}>
      <XPosts text={text} />
    </Files.Provider>
  )
const answer = { __typename: 'Tweet', id_str: '20', text: 'just setting up my twttr', created_at: '2006-03-21T20:50:14.000Z', user: { name: 'jack', screen_name: 'jack', profile_image_url_https: 'https://pbs.twimg.com/a_normal.jpg' }, favorite_count: 300_000, conversation_count: 1 }

afterEach(() => {
  chatPreferences.set('showsXPosts', true)
  jest.restoreAllMocks()
})

it('asks X once for a post a reply links to, shows it, and opens it', async () => {
  const ask = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(answer)))
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue()
  await show('See https://x.com/jack/status/20 and https://twitter.com/jack/status/20?s=20')
  await fireEvent.press(await screen.findByLabelText(/^Post on X by jack, @jack, .*just setting up my twttr, 1 reply, 300000 likes$/))
  expect(open).toHaveBeenCalledWith('https://x.com/jack/status/20')
  expect(ask).toHaveBeenCalledTimes(1)
  expect(String(ask.mock.calls[0]![0])).toMatch(/^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=20&lang=[a-z]+&token=/)
})

it('shows no card for a post X won’t show, or when they’re off', async () => {
  const ask = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
  await show('https://x.com/a/status/21')
  await act(async () => {})
  expect(screen.queryByLabelText(/^Post on X/)).toBeNull()
  chatPreferences.set('showsXPosts', false)
  await show('https://x.com/a/status/22')
  expect(ask).toHaveBeenCalledTimes(1)
})

it('asks X nothing in the demo', async () => {
  const ask = jest.spyOn(globalThis, 'fetch')
  await show(`Like this: ${demoXPostAddress}`, { isDemo: true })
  expect(screen.getByLabelText(/^Post on X by Juno Park/)).toBeTruthy()
  expect(ask).not.toHaveBeenCalled()
})
