/** The context in each view (UsualUI/Thread/ContextGauge.swift, ProfilePhone.swift's `ContextPage`). */
import { describe, expect, it } from 'vitest'
import { compressFooter, contextRowValue, contextTitle, isFilling } from '@/features/profile/ContextPage'

const context = (percent: number, estimated = false) => ({ used: percent * 2000, max: 200_000, percent, estimated })

describe('the chat’s memory', () => {
  it('is Chat memory in Simple, as how full it is, and Context with what it uses in Advanced', () => {
    expect(contextTitle(false)).toBe('Chat memory')
    expect(contextTitle(true)).toBe('Context')
    expect(contextRowValue(context(38), false)).toBe('38% full')
    expect(contextRowValue(context(38, true), true)).toBe('~38% used')
  })

  it('is nearly full from 70%', () => {
    expect(isFilling(context(69))).toBe(false)
    expect(isFilling(context(70))).toBe(true)
  })

  it('says what Make Room and Compress do, and why they wait for a reply', () => {
    const ready = { filling: false, canCompress: true, isCompressing: false, canSend: true }
    expect(compressFooter({ ...ready, advanced: false })).toBe('Sums up older messages so the Bot has room again. You still see them here.')
    expect(compressFooter({ ...ready, advanced: false, filling: true })).toMatch(/^Nearly full\. /u)
    expect(compressFooter({ ...ready, advanced: true, filling: true })).toMatch(/^The context is filling up\. Hermes summarizes/u)
    expect(compressFooter({ ...ready, advanced: true, canCompress: false })).toBe('Compress works between replies. Try again when the Bot has finished.')
  })
})
