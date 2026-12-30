/** The shell's addresses (src/features/shell/routes.ts) and the address ↔ model rules (routeSync.ts). */
import { describe, expect, it } from 'vitest'
import { routeFix, visibleContactOf } from '@/features/shell/routeSync'
import { chatPath, contactPath, gatewayPath, messageJump, parseRoute, roomPath, routeContactId, routeGatewayId, routeHasPanel, routeTab, routinesPath, settingsPath, tabPath } from '@/features/shell/routes'

describe('parseRoute', () => {
  it('reads every kind of address', () => {
    expect(parseRoute('/')).toEqual({ kind: 'home' })
    expect(parseRoute('/g/work')).toEqual({ kind: 'gateway', gatewayId: 'work' })
    expect(parseRoute('/g/work/c/ops')).toEqual({ kind: 'chat', gatewayId: 'work', contactId: 'ops', profile: false, profilePage: '', screen: null, tab: null })
    expect(parseRoute('/g/work/c/ops/profile')).toMatchObject({ kind: 'chat', profile: true, profilePage: '' })
    expect(parseRoute('/g/work/c/ops/profile/routines/abc')).toMatchObject({ kind: 'chat', profile: true, profilePage: 'routines/abc' })
    expect(parseRoute('/g/work/c/ops/computer')).toMatchObject({ kind: 'chat', screen: 'computer', profile: false })
    expect(parseRoute('/g/work/c/ops/browser')).toMatchObject({ kind: 'chat', screen: 'browser' })
    expect(parseRoute('/g/work/r/launch')).toEqual({ kind: 'room', gatewayId: 'work', roomId: 'launch', contactId: 'room:launch', info: false, tab: null })
    expect(parseRoute('/g/work/r/launch/info')).toMatchObject({ kind: 'room', info: true })
    expect(parseRoute('/settings')).toEqual({ kind: 'settings', tab: null })
    expect(parseRoute(routinesPath('work'))).toEqual({ kind: 'routines', gatewayId: 'work' })
    expect(parseRoute('/settings/plugins')).toEqual({ kind: 'settings', tab: 'plugins' })
  })

  it('names a tab of the side pane, and only those a room has', () => {
    const file = { kind: 'file' as const, name: 'q3 plan.md', path: '/Users/me/q3 plan.md' }
    expect(parseRoute(tabPath('work', 'ops', file))).toMatchObject({ kind: 'chat', contactId: 'ops', tab: file })
    expect(parseRoute(tabPath('work', 'ops', { kind: 'terminal', id: 'a1' }))).toMatchObject({ tab: { kind: 'terminal', id: 'a1' } })
    expect(tabPath('work', 'ops', { kind: 'browser' })).toBe('/g/work/c/ops/browser')
    expect(parseRoute(tabPath('work', 'room:launch', { kind: 'roomFile', id: 'att_1', name: 'a.pdf' }))).toMatchObject({ kind: 'room', roomId: 'launch', tab: { kind: 'roomFile', id: 'att_1', name: 'a.pdf' } })
    expect(parseRoute('/g/work/r/launch/tab/commands')).toEqual({ kind: 'unknown' })
    expect(parseRoute('/g/work/c/ops/tab/nothing')).toEqual({ kind: 'unknown' })
    expect(routeTab(parseRoute('/g/work/c/ops/profile/allowed'))).toEqual({ kind: 'profile', page: 'allowed' })
    expect(routeTab(parseRoute('/g/work/r/launch/info'))).toEqual({ kind: 'profile', page: '' })
    expect(routeTab(parseRoute('/g/work/c/ops'))).toBeNull()
  })

  it('calls anything else unknown', () => {
    for (const path of ['/x', '/g', '/g/work/c', '/g/work/x/ops', '/g/work/c/ops/computer/1', '/g/work/r/launch/members', '/settings/a/b', '/g/work/routines/x']) {
      expect(parseRoute(path)).toEqual({ kind: 'unknown' })
    }
  })

  it('decodes names with spaces and slashes, and survives bad escapes', () => {
    expect(parseRoute('/g/my%20gw/c/a%2Fb')).toMatchObject({ gatewayId: 'my gw', contactId: 'a/b' })
    expect(parseRoute('/g/%E0%A4%A/c/ops')).toMatchObject({ gatewayId: '%E0%A4%A' })
  })
})

describe('paths', () => {
  it('round-trips through parseRoute', () => {
    for (const path of [gatewayPath('work'), chatPath('work', 'ops'), chatPath('work', 'a b', { profile: true }), chatPath('w', 'ops', { profile: 'skills/x y' }), chatPath('w', 'ops', { screen: 'computer' }), roomPath('w', 'r1', { info: true }), settingsPath('connection')]) {
      const route = parseRoute(path)
      expect(route.kind).not.toBe('unknown')
    }
    expect(parseRoute(chatPath('w', 'ops', { profile: 'skills/x y' }))).toMatchObject({ profilePage: 'skills/x y' })
  })

  it('opens a room by its contact ID, and its panel as details', () => {
    expect(contactPath('w', 'room:launch')).toBe('/g/w/r/launch')
    expect(contactPath('w', 'room:launch', { panel: true })).toBe('/g/w/r/launch/info')
    expect(contactPath('w', 'ops', { panel: true })).toBe('/g/w/c/ops/profile')
    expect(contactPath('w', 'ops', { messageId: 42 })).toBe('/g/w/c/ops?m=42')
  })

  it('reads the message a search chose', () => {
    expect(messageJump('?m=abc')).toBe('abc')
    expect(messageJump('?m=%20')).toBeNull()
    expect(messageJump('')).toBeNull()
  })

  it('tells the gateway, the chat and the panel', () => {
    const room = parseRoute('/g/w/r/launch/info')
    expect(routeGatewayId(room)).toBe('w')
    expect(routeContactId(room)).toBe('room:launch')
    expect(routeHasPanel(room)).toBe(true)
    expect(routeHasPanel(parseRoute('/g/w/c/ops'))).toBe(false)
    expect(routeGatewayId(parseRoute('/settings'))).toBeNull()
  })
})

describe('routeFix', () => {
  const app = { signedIn: [{ id: 'a' }, { id: 'b' }] } as Parameters<typeof routeFix>[1]

  it('sends home and unknown addresses to the gateway in use', () => {
    expect(routeFix(parseRoute('/'), app, 'a', null)).toEqual({ kind: 'replace', path: '/g/a' })
    expect(routeFix(parseRoute('/nope'), app, 'a', 'a')).toEqual({ kind: 'replace', path: '/g/a' })
  })

  it('switches to a signed-in gateway the address names', () => {
    expect(routeFix(parseRoute('/g/b/c/ops'), app, 'a', 'a')).toEqual({ kind: 'switch', gatewayId: 'b' })
  })

  it('follows the model when it moved to another gateway by itself', () => {
    expect(routeFix(parseRoute('/g/a/c/ops'), app, 'b', 'a')).toEqual({ kind: 'replace', path: '/g/b' })
  })

  it('leaves a gateway this server doesn’t have', () => {
    expect(routeFix(parseRoute('/g/gone/c/ops'), app, 'a', 'a')).toEqual({ kind: 'replace', path: '/g/a' })
  })

  it('leaves matching addresses and Settings alone', () => {
    expect(routeFix(parseRoute('/g/a/c/ops'), app, 'a', 'a')).toBeNull()
    expect(routeFix(parseRoute('/settings'), app, 'a', 'a')).toBeNull()
    expect(routeFix(parseRoute('/'), app, null, null)).toBeNull()
  })
})

describe('visibleContactOf', () => {
  it('is the chat on screen, not one covered by its computer or a phone’s profile', () => {
    expect(visibleContactOf(parseRoute('/g/w/c/ops'), false)).toBe('ops')
    expect(visibleContactOf(parseRoute('/g/w/c/ops/profile'), false)).toBe('ops')
    expect(visibleContactOf(parseRoute('/g/w/c/ops/profile'), true)).toBeNull()
    expect(visibleContactOf(parseRoute('/g/w/c/ops/computer'), false)).toBeNull()
    expect(visibleContactOf(parseRoute('/g/w/r/launch/info'), true)).toBe('room:launch')
    expect(visibleContactOf(parseRoute('/g/w'), false)).toBeNull()
  })
})
