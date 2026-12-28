/** The words for where Usual Bot runs: this Mac, with no server the person knows of. */
import { expect, it } from 'vitest'
import { connectionNoticeText } from '@/features/composer/ConnectionNotice'
import { errorWords, unreachableWords } from '@/gateway/errors'
import { emptyListText } from '@/gateway/linkStatus'

const gateway = { name: 'Studio', address: 'http://100.101.102.103:9119' }

it('say this Mac', () => {
  expect(unreachableWords(gateway)).toContain('on this Mac')
  expect(unreachableWords({ ...gateway, address: 'http://hermes.example.com' })).toContain('that this Mac can reach it')
  expect(errorWords.serverUnreachable).toBe('Usual Bot’s own server stopped. Quit Usual Bot and open it again.')
  expect(emptyListText({ kind: 'offline', hasNetwork: true, problem: null } as never)).toBe('Can’t reach your gateway. Check this Mac’s connection.')
  expect(connectionNoticeText({ hasNetwork: true, problem: errorWords.serverUnreachable }, 'Ops’s chat', null)).toContain('Usual Bot’s own server stopped.')
})
