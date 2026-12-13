/**
 * A message Hermes stored with parts (words and pictures) comes back from history still encoded
 * (src/model/chat/storedContent.ts): the chat shows its words and pictures, never the JSON.
 */
import { describe, expect, it } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { splitAttachments } from '@/model/chat/attachment'
import { parseHistoryMessage } from '@/model/chat/transcriptItem'

const image = '[Image attached at: /Users/you/.hermes/profiles/cmo/cache/documents/upload_1.png]'
const parts = [
  { type: 'text', text: `sure. here you have more data as well\n\n${image}` },
  { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }
]

describe('a message stored with parts', () => {
  it('shows its words and its picture', () => {
    const row = parseHistoryMessage({ role: 'user', text: `\u0000json:${JSON.stringify(parts)}` })!
    const { text, attachments } = splitAttachments(row.text!)
    expect(text).toBe('sure. here you have more data as well')
    expect(attachments).toEqual([{ kind: 'image', path: '/Users/you/.hermes/profiles/cmo/cache/documents/upload_1.png' }])
  })

  it('keeps the whole parts of one cut short', () => {
    const cut = `\u0000json:${JSON.stringify(parts).slice(0, -40)}`
    expect(parseHistoryMessage({ role: 'user', text: cut })!.text).toBe(`sure. here you have more data as well\n\n${image}`)
  })

  it('shows the row as it came when not even its first words are whole', () => {
    const cut = `\u0000json:${JSON.stringify(parts).slice(0, 30)}`
    expect(parseHistoryMessage({ role: 'user', text: cut })!.text).toBe(cut)
  })

  it('leaves other messages as they are', () => {
    expect(parseHistoryMessage({ role: 'user', text: 'json: not a stored row' })!.text).toBe('json: not a stored row')
  })
})

describe('the demo’s Scribe chat', () => {
  it('shows no message’s raw parts', async () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    model.start()
    const scribe = model.thread('scribe')
    const shown = scribe.state.items
    // Its long history loads after the newest messages.
    await expect.poll(() => scribe.state.items !== shown, { timeout: 5000 }).toBe(true)
    const texts = scribe.state.items.flatMap((item) => (item.content.kind === 'user' ? [item.content.text] : []))
    expect(texts.length).toBeGreaterThan(100)
    expect(texts.filter((text) => text.includes('image_url') || text.includes('\u0000json:'))).toEqual([])
    expect(texts.some((text) => text.startsWith('sure. here you have more data as well'))).toBe(true)
    model.stop()
  })
})
