/**
 * Port of HermesKitTests/AttachmentTests.swift's `historyDropsHermesAttachedContext`
 * (src/model/chat/injectedContext.ts).
 */
import { describe, expect, it } from 'vitest'
import { splitAttachments } from '@/model/chat/attachment'
import { stripInjectedContext } from '@/model/chat/injectedContext'

describe('stripInjectedContext', () => {
  // A message naming a file comes back from history with what Hermes read from it after the words
  // (`agent/context_references.py`); the chat shows only the words and the file.
  it("drops Hermes's attached context", () => {
    const block =
      '📎 @file:.hermes/attachments/image (application/octet-stream, 432.6 KB) — binary file, not inlined as text. It is available on disk at `/Users/h/.hermes/attachments/image`.'
    const row = `Add this to my calendar\n\n@file:.hermes/attachments/image\n\n--- Attached Context ---\n\n${block}`
    const { text, attachments } = splitAttachments(stripInjectedContext(row))
    expect(text).toBe('Add this to my calendar')
    expect(attachments).toEqual([{ kind: 'file', path: '.hermes/attachments/image' }])
  })

  it('puts back a file older Hermes named only in the block', () => {
    const older = 'Read this\n\n--- Context Warnings ---\n- big\n\n--- Attached Context ---\n\n📄 @file:`notes v2.md` (12 tokens)\n```md\nhello\n```'
    expect(stripInjectedContext(older)).toBe('Read this\n\n@file:`notes v2.md`')
    expect(stripInjectedContext('Hi\n\n--- Context Warnings ---\n- missing')).toBe('Hi')
  })

  it('leaves the marker alone inside a line', () => {
    const typed = 'My notes say --- Attached Context --- here'
    expect(stripInjectedContext(typed)).toBe(typed)
  })
})
