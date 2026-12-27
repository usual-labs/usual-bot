/** Port of UsualTests/AgentNotificationsTests.swift and AppBadgeTests.swift: what the page says itself, and the count. */
import { describe, expect, it } from 'vitest'
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type AlertSituation, alertWay, alertWords, badgeCount, bodyLine, badgedTitle, chatTag, previewLimit } from '@/model/notifications/alerts'
import { composeTitle } from '@/model/notifications/pageTitle'
import { aboutChat, gatewaysShown, type ShownNotification } from '@/model/notifications/shelf'

const situation: AlertSituation = { kind: 'message', wanted: true, notifies: true, muted: false, pushActive: false, pageVisible: false, canNotify: true }

describe('alertWay', () => {
  it('shows in the page while it’s in front, and as the browser’s notification while it’s hidden', () => {
    expect(alertWay({ ...situation, pageVisible: true })).toBe('inTab')
    expect(alertWay(situation)).toBe('system')
    expect(alertWay({ ...situation, canNotify: false })).toBe('none')
  })

  it('says nothing about what you turned off, muted, or turned the gateway off for', () => {
    expect(alertWay({ ...situation, wanted: false })).toBe('none')
    expect(alertWay({ ...situation, muted: true, pageVisible: true })).toBe('none')
    expect(alertWay({ ...situation, notifies: false })).toBe('none')
  })

  it('leaves messages and requests to push once the gateway pushes here, but not tasks and goals', () => {
    expect(alertWay({ ...situation, pushActive: true })).toBe('none')
    expect(alertWay({ ...situation, kind: 'needsYou', pushActive: true, pageVisible: true })).toBe('none')
    expect(alertWay({ ...situation, kind: 'taskFinished', pushActive: true })).toBe('system')
    expect(alertWay({ ...situation, kind: 'goalEnded', pushActive: true, pageVisible: true })).toBe('inTab')
    expect(alertWay({ ...situation, kind: 'routineResult', pushActive: true })).toBe('system')
    // Push sends an ask for the Bot's computer as a message, which “Only When It Needs Me” holds back.
    expect(alertWay({ ...situation, kind: 'needsYou', pushActive: true, heldBack: true })).toBe('system')
  })
})

describe('alertWords', () => {
  const forge = { name: 'Forge' }
  const alert = (kind: AgentAlert['kind'], fields: Partial<AgentAlert> = {}): AgentAlert => ({ id: 'a', kind, preview: 'The build passed.', ...fields })

  it('titles each kind as the Mac does', () => {
    expect(alertWords(alert('message'), forge, true)).toEqual({ title: 'Forge', body: 'The build passed.' })
    expect(alertWords(alert('needsYou'), forge, true).title).toBe('Forge needs you')
    expect(alertWords(alert('taskFinished'), forge, true).title).toBe('Forge finished a background task')
    expect(alertWords(alert('goalEnded'), forge, true).title).toBe('Forge’s goal ended')
    expect(alertWords(alert('routineResult', { subtitle: 'New papers' }), forge, true)).toEqual({ title: 'Forge filed a result', subtitle: 'New papers', body: 'The build passed.' })
    expect(alertWords(alert('routineResult'), forge, false).body).toBe('Open the Inbox to read it.')
  })

  it('keeps what was said out with previews off', () => {
    const words = alertWords(alert('needsYou', { preview: 'Can I delete the old backups?' }), forge, false)
    expect(words.body).toBe('Open Usual Bot to answer.')
    expect(words.body).not.toContain('backups')
  })

  it('titles a room’s message with who spoke, over the room’s name, and cuts a long preview', () => {
    const inRoom = alert('message', { subtitle: 'Scribe', sender: 'scribe' })
    expect(alertWords(inRoom, { name: 'Launch' }, true)).toEqual({ title: 'Scribe', subtitle: 'Launch', body: 'The build passed.' })
    expect(bodyLine(alertWords(inRoom, { name: 'Launch' }, true))).toBe('Launch · The build passed.')
    // Previews off say only that the room has one.
    expect(alertWords(inRoom, { name: 'Launch' }, false)).toEqual({ title: 'Launch', body: 'New message. Open Usual Bot to read it.' })
    const long = alertWords(alert('message', { preview: 'x'.repeat(500) }), forge, true).body
    expect(long).toHaveLength(previewLimit)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('the count', () => {
  function model(contacts: Array<Pick<Contact, 'id' | 'unreadCount'>>, threads: Record<string, number> = {}, rooms: Record<string, number> = {}) {
    return {
      contacts: contacts as Contact[],
      threads: new Map(Object.entries(threads).map(([id, unreadCount]) => [id, { unreadCount }])),
      rooms: new Map(Object.entries(rooms).map(([id, unreadCount]) => [id, { unreadCount }]))
    } as unknown as Pick<GatewayModel, 'contacts' | 'threads' | 'rooms'>
  }

  it('adds up unread replies, the open threads’ own counts first, less muted chats', () => {
    const counted = model(
      [
        { id: 'forge', unreadCount: 1 },
        { id: 'scribe', unreadCount: 2 },
        { id: 'room:abc', unreadCount: 0 },
        { id: 'quiet', unreadCount: 7 }
      ],
      { forge: 3 },
      { 'room:abc': 4 }
    )
    expect(badgeCount(counted, (id) => id !== 'quiet')).toBe(3 + 2 + 4)
  })

  it('leads the title with the count and what waits on you', () => {
    expect(badgedTitle('Usual Bot', 0)).toBe('Usual Bot')
    expect(badgedTitle('Usual Bot', 120)).toBe('(99+) Usual Bot')
    expect(composeTitle('Forge – Usual Bot', 2, 'Scribe needs you')).toBe('(2) Scribe needs you · Forge – Usual Bot')
    expect(composeTitle('Forge – Usual Bot', 4, '3 waiting on you')).toBe('(4) 3 waiting on you · Forge – Usual Bot')
    expect(composeTitle('Forge – Usual Bot', 0, null)).toBe('Forge – Usual Bot')
  })
})

describe('notifications shown', () => {
  const shown = (tag: string, data: ShownNotification['data']): ShownNotification => ({ tag, data, close: () => undefined })

  it('tags a chat’s notifications as the plugin does', () => {
    expect(chatTag('gw', 'forge')).toBe('gw/forge')
    expect(chatTag(null, 'forge')).toBe('forge')
  })

  it('finds a chat’s, an older plugin’s only while there’s one gateway', () => {
    const list = [
      shown('gw/forge', { gateway: 'gw', chat: 'forge', kind: 'message' }),
      shown('other/forge', { gateway: 'other', chat: 'forge', kind: 'message' }),
      shown('forge', null),
      shown('gw/scribe', { gateway: 'gw', chat: 'scribe', kind: 'needsYou' })
    ]
    expect(aboutChat(list, 'gw', 'forge', 1).map((item) => item.tag)).toEqual(['gw/forge', 'forge'])
    expect(aboutChat(list, 'gw', 'forge', 2).map((item) => item.tag)).toEqual(['gw/forge'])
    expect(aboutChat(list, 'gw', null, 2).map((item) => item.tag)).toEqual(['gw/forge', 'gw/scribe'])
    expect([...gatewaysShown(list)].sort()).toEqual(['gw', 'other'])
  })
})
