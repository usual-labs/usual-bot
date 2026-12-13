/** Port of the search half of main's PR #171: a message's words, without Markdown links or table pipes. */
import { describe, expect, it } from 'vitest'
import { plainMessage } from '@/model/chat/attachment'
import { gatewayHit, type GatewaySearchResult } from '@/model/search/gatewaySearch'
import { MessageSearch } from '@/model/search/messageSearch'

describe('a message’s words', () => {
  it('shows links by their words and tables as cells', () => {
    const text = 'Two options:\n| Plan | Cost |\n|---|:---:|\n| Free | ~$6 a month |\nSee [their limits](https://docs.example.com/limits) first.'
    expect(plainMessage(text)).toBe('Two options: Plan · Cost Free · ~$6 a month See their limits first.')
  })

  it('doesn’t find a message by its link’s address', () => {
    // The loaded message is searched as plain text, where a link is only its words; an address the
    // gateway's cut left open counts as much as a whole one.
    const search = MessageSearch.parse('limits')!
    for (const snippet of ['see [their >>>limits<<<](https://docs.example.com/limits) for the free plan', 'the free plan: see [their >>>limits<<<](https://docs.example...']) {
      const result: GatewaySearchResult = { sessionId: 's', lineageRoot: null, role: 'assistant', snippet }
      const hit = gatewayHit(result, 'atlas', search)!
      expect(hit.needle.some((word) => ['https', 'docs', 'example', 'com'].includes(word))).toBe(false)
      expect(hit.needle).toContain('limits')
    }
  })
})
