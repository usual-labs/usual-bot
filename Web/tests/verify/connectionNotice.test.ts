import { describe, expect, it } from 'vitest'
import { connectionNoticeText } from '@/features/composer/ConnectionNotice'
import { errorWords } from '@/gateway/errors'

describe('connectionNoticeText', () => {
  const noon = new Date(2026, 11, 6, 12, 0).getTime()

  it('says the gateway is out of reach, and what the chat shows', () => {
    expect(connectionNoticeText({ hasNetwork: true, problem: errorWords.timedOut }, 'Forge’s chat', null, noon)).toBe('Can’t reach your gateway. This is Forge’s chat as last loaded.')
  })

  it('says no network when the device is offline', () => {
    expect(connectionNoticeText({ hasNetwork: false, problem: errorWords.noNetwork }, 'Forge’s chat', null, noon)).toBe('No network. This is Forge’s chat as last loaded.')
  })

  // On the web the page talks to our server, which talks to the gateway: when the server itself is
  // gone, blaming the gateway sends people to check the wrong thing.
  it('names the app’s own server when that is what can’t be reached', () => {
    expect(connectionNoticeText({ hasNetwork: true, problem: errorWords.serverUnreachable }, 'Forge’s chat', null, noon)).toBe('Usual Bot’s own server stopped. Quit Usual Bot and open it again. This is Forge’s chat as last loaded.')
  })
})
