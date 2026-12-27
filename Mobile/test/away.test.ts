/** What the app says and shows outside its own window: notifications, the icon's menu and number, the widgets, the share sheet's top row. */
import '../src/phone/globals'
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { AppModel } from '@/model/AppModel'
import { notificationChoices } from '@/model/notifications/choices'
import { announceResult, routineInbox } from '@/model/routines/inbox'
import type { OwnNote } from '../modules/notification-answers'
import type { QuickAction } from '../modules/phone-parts'
import { startDemo } from '../src/brain'
import { readLink } from '../src/linkText'
import { startNotifications } from '../src/outside/notifications'
import { quickActionsFor } from '../src/outside/quickActions'
import { noteMessaged } from '../src/outside/suggestions'
import { glanceOf } from '../src/outside/widgets'
import { push } from '../src/push/push'

const mockShown: OwnNote[] = []
const mockReading: Array<string | null> = []
const mockBadges: number[] = []
const mockMessaged: Array<{ conversation: string; name: string; isRoom: boolean }> = []
jest.mock('../modules/notification-answers', () => ({
  native: {
    allow: async () => true,
    permission: async () => 'authorized',
    show: async (note: OwnNote) => void mockShown.push(note),
    shown: async () => mockShown.map(({ tag, gateway, chat, kind, prompt }) => ({ tag, gateway, chat, kind, prompt })),
    remove: async (tags: string[]) => void mockShown.splice(0, mockShown.length, ...mockShown.filter(({ tag }) => !tags.includes(tag))),
    reading: async (_gateway: string, chat: string | null) => void mockReading.push(chat),
    addListener: () => ({ remove: () => {} })
  }
}))
jest.mock('../modules/phone-parts', () => ({
  native: { setBadge: async (count: number) => void mockBadges.push(count), messaged: async (chat: never) => void mockMessaged.push(chat), drawFaces: async (_faces: object[], _side: number, name: string) => `${name}.png` }
}))
jest.mock('../src/avatars', () => ({ avatarPicture: () => 1, mainPicture: 2, assetFile: async (_picture: number, name: string) => `${name}.png` }))

let app: AppModel
let stop: () => void
beforeEach(async () => {
  for (const seen of [mockShown, mockReading, mockBadges, mockMessaged]) seen.length = 0
  jest.restoreAllMocks()
  app = startDemo()
  stop = startNotifications(app)
  await settle()
})
afterEach(() => {
  stop()
  app.stop()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const say = async (chat: string, alert: AgentAlert) => {
  const gateway = app.active!
  gateway.events.emit('alert', { contact: gateway.contact(chat)!, alert })
  await settle()
}
const message = (id: string): AgentAlert => ({ id, kind: 'message', preview: 'Draft ready.' })

describe('notifications', () => {
  it('says nothing about a chat the other app on this phone tells about', async () => {
    await say('scribe', message('1'))
    expect(mockShown).toEqual([])
  })

  it('shows each message by itself, with the Bot’s picture and a reply on it', async () => {
    jest.spyOn(push, 'hears').mockImplementation((_, chat) => chat === 'scribe')
    await say('scribe', message('1'))
    await say('scribe', message('2'))
    await say('forge', message('3'))
    expect(mockShown.map(({ tag, chat }) => [tag, chat])).toEqual([['1', 'scribe'], ['2', 'scribe']])
    expect(mockShown[0]).toMatchObject({ category: 'usualbot.message', name: 'Scribe', sender: 'Scribe', picture: expect.stringContaining('scribe') })
    expect(mockShown[0]!.body).toContain('Draft ready.')
  })

  it('shows no words and no face when previews are off', async () => {
    jest.spyOn(push, 'hears').mockReturnValue(true)
    notificationChoices.set('previews', false)
    await say('scribe', message('1'))
    notificationChoices.set('previews', true)
    expect(mockShown[0]!.body).not.toContain('Draft ready.')
    expect(mockShown[0]!.picture).toBeUndefined()
  })

  it('says which room a Bot spoke in, under its name', async () => {
    jest.spyOn(push, 'hears').mockReturnValue(true)
    const room = app.active!.contacts.find(({ kind }) => kind === 'room')!
    await say(room.id, { ...message('1'), sender: 'scribe', subtitle: 'Scribe' })
    expect(mockShown[0]).toMatchObject({ title: 'Scribe', subtitle: `Work · ${room.name}`, body: 'Draft ready.', sender: 'Scribe' })
  })

  it('tells of a result in the Inbox, which opens its Bot’s chat', async () => {
    jest.spyOn(push, 'hears').mockReturnValue(true)
    const result = { ...routineInbox(app.active!).results.find(({ profile }) => profile === 'ops')!, unread: true, running: false, preview: 'Three things to know.' }
    announceResult(app.active!, result)
    await settle()
    expect(mockShown[0]).toMatchObject({ title: expect.stringMatching(/ filed a result$/), subtitle: `Work · ${result.routineName}`, body: 'Three things to know.' })
    expect(mockShown[0]!.category).toBeUndefined()
    notificationChoices.set('previews', false)
    announceResult(app.active!, { ...result, sessionId: 'another' })
    await settle()
    notificationChoices.set('previews', true)
    expect(mockShown.at(-1)!.body).toBe('Open Usual Bot to see the Bot.')
  })

  it('leaves what the gateway pushes to the push', async () => {
    jest.spyOn(push, 'hears').mockReturnValue(true)
    jest.spyOn(push, 'isPushed').mockReturnValue(true)
    await say('scribe', message('1'))
    expect(mockShown).toEqual([])
  })

  it('takes a chat’s down once you’ve read it, and tells iOS which one you’re reading', async () => {
    jest.spyOn(push, 'hears').mockReturnValue(true)
    await say('scribe', message('1'))
    app.active!.setVisibleContact('scribe')
    await settle()
    expect(mockShown).toEqual([])
    expect(mockReading.at(-1)).toBe('scribe')
  })

  it('keeps the icon’s number on what’s unread', async () => {
    await settle()
    expect(mockBadges.at(-1)).toBeGreaterThan(0)
  })
})

it('offers what waits, a new message and the Bots you last wrote with from the icon, four in all', () => {
  const actions: QuickAction[] = quickActionsFor(app.active!)
  expect(actions).toHaveLength(4)
  expect(actions.map(({ title }) => title).slice(0, 2)).toEqual(['Waiting on You', 'New Message'])
  expect(actions.map(({ link }) => readLink(link)?.kind)).toEqual(['waiting', 'new', 'chat', 'chat'])
  const latest = app.active!.orderedContacts.filter(({ kind }) => kind === 'agent').sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
  expect(actions.slice(2).map(({ title }) => title)).toEqual(latest.slice(0, 2).map(({ name }) => name))
})

it('tells the widgets who waits and who works, without a word of a chat', () => {
  const gateway = app.active!
  const glance = glanceOf(gateway)
  expect(glance.waiting.length).toBeGreaterThan(0)
  for (const chat of [...glance.waiting, ...glance.working]) expect(chat.tint).toMatch(/^#[0-9a-f]{6}$/)
  const said = gateway.contacts.flatMap(({ preview }) => (preview && preview.length > 12 ? [preview] : []))
  for (const words of said) expect(JSON.stringify(glance)).not.toContain(words)
})

it('tells iOS nothing of the demo’s chats, and only the name of yours', async () => {
  const gateway = app.active!
  await noteMessaged(gateway, 'scribe')
  expect(mockMessaged).toEqual([])
  Object.assign(gateway, { isDemo: false })
  await noteMessaged(gateway, 'scribe')
  expect(mockMessaged).toEqual([{ conversation: `${gateway.id}/scribe`, name: 'Scribe', isRoom: false, picture: expect.any(String) }])
  Object.assign(gateway, { isDemo: true })
})
