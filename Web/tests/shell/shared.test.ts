/** Something shared to the app (src/model/share): which chats take it, and putting it in one's message box. */
import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { putInChat } from '@/features/installed/SendToSheet'
import { composerState } from '@/features/composer/composerState'
import { shareRefusal } from '@/model/share/shared'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [] }

describe('something shared to the app', () => {
  it('sends files to Bots only', () => {
    const file = new File(['a'], 'a.txt')
    expect(shareRefusal({ text: '', files: [file] }, { kind: 'room' })).toBe('Rooms take text and links only. Pick a Bot to send files.')
    expect(shareRefusal({ text: 'Hi', files: [] }, { kind: 'room' })).toBeNull()
    expect(shareRefusal({ text: '', files: [file] }, { kind: 'agent' })).toBeNull()
  })

  it('puts it in the chat’s message box after what’s there', async () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const work = app.active!
    const atlas = work.contact('atlas')!
    work.drafts.setText('atlas', 'Before')
    await putInChat(work, atlas, { text: 'Shared', files: [new File(['a'], 'a.txt', { type: 'text/plain' })] })
    expect(work.drafts.text('atlas')).toBe('Before\n\nShared')
    expect(composerState(work.id, 'atlas').attachments.map((file) => file.name)).toEqual(['a.txt'])
  })
})
