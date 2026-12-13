/** Ports of HermesKit's ChatExportTests: the file's name, asking Hermes for it, and an older Hermes without `session.export`. */
import { describe, expect, it } from 'vitest'
import { demoExport, exportChat, exportFileName, exportUnavailable, exportWords, offersExport } from '@/model/chat/chatExport'
import type { ChatThread } from '@/model/chat/ChatThread'
import { ThreadState } from '@/model/chat/threadState'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

function gateway(answer: (params: Record<string, unknown>) => unknown) {
  const sent: Array<{ method: string; params: Record<string, unknown>; timeout?: number }> = []
  const link = {
    request: async (method: string, params: Record<string, unknown>, timeout?: number) => {
      sent.push({ method, params, timeout })
      return answer(params)
    }
  }
  return { model: { isDemo: false, onlineLink: link } as unknown as GatewayModel, sent }
}

const chat = (sessionId: string | null) => ({ sessionId, state: ThreadState.fromHistory([{ role: 'user', text: 'Hi <there>', reactions: [] }], false) }) as unknown as ChatThread

describe('Export Chat', () => {
  it('names the file after the Bot and the day where you are, without path separators', () => {
    expect(exportFileName('markdown', 'Atlas', new Date(2026, 11, 8, 23, 30))).toBe('Atlas chat 2026-12-08.md')
    expect(exportFileName('html', 'R&D/Ops: West', new Date(2026, 0, 2))).toBe('R&D-Ops- West chat 2026-01-02.html')
    expect(exportFileName('json', 'Atlas', new Date(2026, 0, 2))).toBe('Atlas chat 2026-01-02.json')
  })

  it('asks Hermes to render the chat, hiding secrets when asked', async () => {
    const { model, sent } = gateway(() => ({ format: 'md', content: '# Chat' }))
    const done = await exportChat(model, chat('live-1'), 'markdown', true)
    expect(done).toEqual({ format: 'markdown', content: '# Chat' })
    expect(sent).toEqual([{ method: 'session.export', params: { session_id: 'live-1', format: 'md', redact: true }, timeout: 60_000 }])
  })

  it('stops offering Export on a Hermes without it', async () => {
    const { model } = gateway(() => {
      throw Object.assign(new Error('Method not found'), { code: -32601 })
    })
    const thread = chat('live-1')
    expect(offersExport(model, thread)).toBe(true)
    await expect(exportChat(model, thread, 'json', false)).rejects.toThrow(exportWords.unsupported)
    expect(offersExport(model, thread)).toBe(false)
  })

  it('says to connect while the chat isn’t attached', () => {
    const { model } = gateway(() => ({}))
    expect(exportUnavailable(model, chat(null))).toBe(exportWords.unavailable)
    expect(exportUnavailable(model, chat('live-1'))).toBeNull()
  })

  it('renders the demo’s chats itself, escaping a web page', () => {
    const items = ThreadState.fromHistory([{ role: 'user', text: 'Hi <there>', reactions: [] }, { role: 'assistant', text: 'Hello', reactions: [] }], false).items
    expect(demoExport(items, 'markdown').content).toBe('## You\n\nHi <there>\n\n## Bot\n\nHello')
    expect(demoExport(items, 'html').content).toContain('<pre>Hi &lt;there></pre>')
    expect(JSON.parse(demoExport(items, 'json').content)).toEqual({ messages: [{ role: 'user', content: 'Hi <there>' }, { role: 'assistant', content: 'Hello' }] })
  })
})
