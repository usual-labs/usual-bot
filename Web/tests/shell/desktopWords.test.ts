/**
 * In Usual Bot Desktop there's no browser and no server the person knows of: the page says "this
 * Mac". The web keeps its own words. `isDesktop` is read once, when the page's code loads, so each
 * side loads the modules afresh.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

async function load(desktop: boolean) {
  vi.resetModules()
  if (desktop) vi.stubGlobal('window', { usualBotDesktop: { onTitleBar: () => () => undefined } })
  const errors = await import('@/gateway/errors')
  const status = await import('@/gateway/linkStatus')
  const notice = await import('@/features/composer/ConnectionNotice')
  const links = await import('@/lib/desktop')
  return { errors, status, notice, links }
}

const gateway = { name: 'Studio', address: 'http://100.101.102.103:9119' }
const offline = { kind: 'offline', hasNetwork: true, problem: null } as const

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('the words for where Usual Bot runs', () => {
  it('say this Mac in the app', async () => {
    const { errors, status, notice, links } = await load(true)
    expect(errors.unreachableWords(gateway)).toContain('on this Mac')
    expect(errors.unreachableWords({ ...gateway, address: 'http://hermes.example.com' })).toContain('that this Mac can reach it')
    expect(errors.errorWords.serverUnreachable).toBe('Usual Bot’s own server stopped. Quit Usual Bot and open it again.')
    expect(status.emptyListText(offline as never)).toBe('Can’t reach your gateway. Check this Mac’s connection.')
    expect(notice.connectionNoticeText({ hasNetwork: true, problem: errors.errorWords.serverUnreachable }, 'Ops’s chat', null)).toContain('Usual Bot’s own server stopped.')
    expect(links.newTab).toBe('in your browser')
  })

  it('keep the web’s own on the web', async () => {
    const { errors, status, links } = await load(false)
    expect(errors.unreachableWords(gateway)).toContain('where the Usual Bot server runs')
    expect(errors.errorWords.serverUnreachable).toBe('Can’t reach the Usual Bot server. Check your connection.')
    expect(status.emptyListText(offline as never)).toContain('the Usual Bot server can reach it')
    expect(links.newTab).toBe('in a new tab')
  })
})
