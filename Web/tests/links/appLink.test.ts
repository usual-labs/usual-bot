/** Ports of HermesKitTests' ChatLinkTests.swift and ShortcutTests.swift (links). */
import { describe, expect, it } from 'vitest'
import { appLinkParts, copiedLink, gatewayOfLink, linkTag, linkTextLimit, parseAppLink } from '@/model/links/appLink'
import { LinkInbox } from '@/model/links/linkInbox'

const home = 'https://hermes.example.com'
const tailnet = 'http://100.101.102.103:9119'

describe('A usualbot:// link', () => {
  it('reads its text into the message box', () => {
    expect(parseAppLink('usualbot://chat/forge?text=Check%20the%20deploy')).toEqual({ kind: 'chat', chat: 'forge', text: 'Check the deploy' })
    expect(parseAppLink('usualbot://chat/forge?text=%20%20')).toEqual({ kind: 'chat', chat: 'forge', text: null })
    expect(parseAppLink(`usualbot://chat/forge?text=${'a'.repeat(linkTextLimit + 50)}`)).toEqual({ kind: 'chat', chat: 'forge', text: 'a'.repeat(linkTextLimit) })
    expect(parseAppLink('usualbot://chat/room:abc-123')).toEqual({ kind: 'chat', chat: 'room:abc-123', text: null })
    expect(parseAppLink('usualbot://chat/room%3Aabc-123')).toEqual({ kind: 'chat', chat: 'room:abc-123', text: null })
  })

  it('opens the lists, in this app’s own scheme too', () => {
    expect(parseAppLink('usualbot://new')).toEqual({ kind: 'new' })
    expect(parseAppLink('USUALBOT://waiting')).toEqual({ kind: 'waiting' })
    expect(parseAppLink('usualbotdesktop://chat/forge')).toEqual({ kind: 'chat', chat: 'forge', text: null })
    expect(parseAppLink('usualbotdesktop://setup?address=https%3A%2F%2Fhermes.example.com')).toEqual({ kind: 'setup', link: 'usualbot://setup?address=https%3A%2F%2Fhermes.example.com' })
  })

  it('is nothing when it names nothing', () => {
    for (const link of ['usualbot://chat', 'usualbot://chat/', 'usualbot://chat/a/b', 'usualbot://setup', 'usualbot://elsewhere', 'https://hermes.example.com/chat/forge', 'forge', '']) expect(parseAppLink(link)).toBeNull()
  })
})

describe('A copied link', () => {
  it('reads back with IDs only', () => {
    const row = copiedLink('room:abc-123', home, { kind: 'row', row: 42 })
    expect(row).toBe(`usualbot://chat/room:abc-123?gateway=${linkTag(home)}&row=42`)
    expect(parseAppLink(row)).toEqual({ kind: 'copied', chat: 'room:abc-123', message: { kind: 'row', row: 42 }, gateway: linkTag(home) })
    const time = copiedLink('forge', home, { kind: 'time', at: 1_780_000_000_250 })
    expect(parseAppLink(time)).toMatchObject({ kind: 'copied', message: { kind: 'time', at: 1_780_000_000_250 } })
    expect(parseAppLink(copiedLink('forge', home))).toEqual({ kind: 'copied', chat: 'forge', message: null, gateway: linkTag(home) })
    expect(parseAppLink('usualbot://chat/forge?row=abc')).toEqual({ kind: 'chat', chat: 'forge', text: null })
  })

  it('has a tag that says nothing of the gateway’s address', () => {
    // What the Mac and iPhone make of the same address (`GatewayAddress.linkTag`), checked with `shasum -a 256`.
    expect(linkTag(home)).toBe('7bde8801e9d5')
    expect(linkTag(home)).toHaveLength(12)
    expect(linkTag('https://HERMES.example.com/')).toBe(linkTag(home))
    expect(linkTag(tailnet)).not.toBe(linkTag(home))
  })

  it('opens on its own gateway, and says when that isn’t added', () => {
    const gateways = [
      { id: 'work', address: home },
      { id: 'home', address: tailnet }
    ]
    const active = { id: 'work', lists: (chat: string) => chat === 'forge' }
    const link = (chat: string, address: string | null) => ({ chat, gateway: address === null ? null : linkTag(address) })
    expect(gatewayOfLink(link('scout', tailnet), gateways, active)).toBe('home')
    expect(gatewayOfLink(link('scout', home), gateways, active)).toBe('work')
    expect(gatewayOfLink(link('scout', null), gateways, active)).toBe('work')
    expect(gatewayOfLink(link('scout', 'https://elsewhere.example.com'), gateways, active)).toBeNull()
    // The same gateway, reached at another address by the device that copied it.
    expect(gatewayOfLink(link('forge', 'https://elsewhere.example.com'), gateways, active)).toBe('work')
    expect(gatewayOfLink(link('scout', 'https://elsewhere.example.com'), gateways.slice(0, 1), active)).toBe('work')
  })
})

describe('Links in words', () => {
  it('end where the sentence goes on', () => {
    expect(appLinkParts('See usualbot://chat/forge?row=3, then (usualbot://waiting).')).toEqual([
      { text: 'See ', isLink: false },
      { text: 'usualbot://chat/forge?row=3', isLink: true },
      { text: ', then (', isLink: false },
      { text: 'usualbot://waiting', isLink: true },
      { text: ').', isLink: false }
    ])
    expect(appLinkParts('usualbot://nowhere here')).toEqual([{ text: 'usualbot://nowhere here', isLink: false }])
    expect(appLinkParts('No links')).toEqual([{ text: 'No links', isLink: false }])
  })
})

describe('The inbox', () => {
  it('keeps what nobody took yet', () => {
    const inbox = new LinkInbox()
    let heard = 0
    inbox.subscribe(() => heard++)
    inbox.open({ kind: 'waiting' })
    inbox.open({ kind: 'setup', link: 'usualbot://setup?address=x' })
    expect(heard).toBe(2)
    expect(inbox.take((link) => link.kind === 'setup')).toHaveLength(1)
    expect(inbox.take(() => true)).toEqual([{ kind: 'waiting' }])
    expect(inbox.take(() => true)).toEqual([])
  })
})
