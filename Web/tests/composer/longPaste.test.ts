import { describe, expect, it } from 'vitest'
import { pastesGoAsText, puttingBack, withPastes } from '@/features/composer/longPaste'
import { pastedAttachment } from '@/model/chat/pastedText'

const file = (name: string) => ({ id: name, name, data: new Blob(['x']) })

describe('long pastes in the box', () => {
  it('go as their text only when files can’t go now, and only pastes wait', () => {
    const paste = pastedAttachment('log')
    expect(pastesGoAsText([paste], false, true)).toBe(false)
    // Offline: they can wait in the chat as text.
    expect(pastesGoAsText([paste], false, false)).toBe(true)
    // A reply running: they steer it.
    expect(pastesGoAsText([paste], true, true)).toBe(true)
    expect(pastesGoAsText([paste, file('photo.png')], true, false)).toBe(false)
    expect(pastesGoAsText([], true, false)).toBe(false)
  })

  it('follow what you wrote', async () => {
    expect(await withPastes('Why did it fail?', [pastedAttachment('line 1\nline 2')])).toBe('Why did it fail?\n\nline 1\nline 2')
  })

  it('go back in the message after what’s there', () => {
    expect(puttingBack('', 'log')).toBe('log')
    expect(puttingBack('Why?', 'log')).toBe('Why?\nlog')
    expect(puttingBack('Why?\n', 'log')).toBe('Why?\nlog')
  })
})
