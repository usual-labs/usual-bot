/** How full a chat is, in words. */
import { describe, expect, it } from 'vitest'
import { compressFooter, contextRowValue, isFilling } from '@/features/profile/ContextPage'

const context = (percent: number, estimated = false) => ({ used: percent * 2000, max: 200_000, percent, estimated })

describe('the chat’s memory', () => {
  it('says how full it is', () => {
    expect(contextRowValue(context(38))).toBe('38% full')
    expect(contextRowValue(context(38, true))).toBe('~38% full')
  })

  it('is nearly full from 70%', () => {
    expect(isFilling(context(69))).toBe(false)
    expect(isFilling(context(70))).toBe(true)
  })

  it('says what Make Room does, and why it waits for a reply', () => {
    const ready = { filling: false, canCompress: true, isCompressing: false, canSend: true }
    expect(compressFooter(ready)).toBe('Sums up older messages. You still see them here.')
    expect(compressFooter({ ...ready, filling: true })).toMatch(/^Nearly full\. /u)
    expect(compressFooter({ ...ready, canCompress: false })).toBe('Try again once the Bot has finished.')
  })
})
