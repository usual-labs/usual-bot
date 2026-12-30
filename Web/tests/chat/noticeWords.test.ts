import { describe, expect, it } from 'vitest'
import { joinPluginUpdates, noticeRequest, noticeWords } from '@/model/chat/noticeWords'
import { ThreadState } from '@/model/chat/threadState'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'

const off = 'Turn this off with `hermes plugins auto-update off`.'
const updates = (names: string) => `✓ Plugins updated automatically: ${names}. ${off}`
const event = (type: string, payload: Record<string, unknown>) => ({ type, session_id: 's', payload }) as unknown as GatewayEvent
const texts = (state: ThreadState) => state.items.map(({ content }) => (content.kind === 'notice' || content.kind === 'user' ? content.text : content.kind))

describe('a notice’s words', () => {
  it('counts plugin updates and lists them behind Show More', () => {
    const words = noticeWords({ text: updates('google (b39209a8 → 4ddf7c2c), qqbot') })
    expect(words.line).toBe('✓ 2 plugins updated')
    expect(words.more?.rows).toEqual([
      { name: 'google', value: 'b39209a8 → 4ddf7c2c', isCode: true },
      { name: 'qqbot', value: 'Updated', isCode: false }
    ])
    expect(noticeWords({ text: updates('google (b39209a8 → 4ddf7c2c)') }).line).toBe('✓ google updated')
  })

  it('says a plugin’s problem in a line, with something to do about it', () => {
    const review = noticeWords({ text: 'Plugin update for google needs your review; nothing was changed. Run `hermes plugins update google` in a terminal. (new dependency: httpx (0.28))' })
    expect(review.line).toBe('The google plugin’s update needs your review')
    expect(review.more?.paragraphs).toContain('new dependency: httpx (0.28)')
    expect(noticeWords({ text: 'Plugin update for google needs a newer Hermes; nothing was changed. Run `hermes update`, and it applies on the next check. (needs 1.2)' }).more?.ask).toBeNull()
    expect(noticeWords({ text: 'Plugin update for google could not be applied automatically. Run `hermes plugins update google` in a terminal to see why. (git failed)' }).line).toBe('The google plugin couldn’t update')
    const broken = noticeWords({ text: "⚠ Plugin 'weather' is enabled but failed to load: its Python dependencies are missing from the environment Hermes runs in (httpx, pydantic). Run `hermes pm repair`, then restart Hermes." })
    expect(broken.line).toBe('The weather plugin isn’t working')
    expect(broken.more?.paragraphs).toEqual(['It’s missing parts it needs: httpx, pydantic.'])
    expect(broken.more?.ask?.label).toBe('Ask Main Bot to Fix It')
  })

  it('names the model that answers instead, and why', () => {
    const words = noticeWords({
      text: '⚠️ Model fallback: claude-opus-5-6 via anthropic could not respond (rate limit: HTTP 429: Slow down (really).); using gpt-5.5 via openai-codex. Primary retry eligible in ~60 s; recovery is not guaranteed.'
    })
    expect(words.line).toBe('gpt-5.5 is answering instead')
    expect(words.more?.rows.map(({ value }) => value)).toEqual(['claude-opus-5-6', 'Rate limit'])
    expect(words.more?.paragraphs).toEqual(['HTTP 429: Slow down (really).'])
    expect(noticeWords({ text: '⚠️ Model fallback: a via b could not respond (request timeout); using c via d.' }).more?.paragraphs).toEqual([])
  })

  it('says which memory is off', () => {
    const words = noticeWords({
      text: "⚠ Memory provider 'honcho' is not installed, so external memory is off for this session. security.allow_lazy_installs is off, so Hermes did not fetch it: run `hermes plugins install honcho`."
    })
    expect(words.line).toBe('honcho memory is off')
    expect(words.more?.ask?.label).toBe('Ask Main Bot to Install It')
  })

  it('keeps an error behind what failed, and leaves a short one as it is', () => {
    const error = `Error code: 400 - ${'x'.repeat(200)}`
    expect(noticeWords({ text: `Couldn’t summarise the chat: ${error}` })).toMatchObject({ line: 'Couldn’t summarise the chat', more: { paragraphs: [error] } })
    expect(noticeWords({ text: `Forge couldn’t answer: ${error}` }).line).toBe('Forge couldn’t answer')
    expect(noticeWords({ text: 'Couldn’t react: Not connected.' })).toEqual({ line: 'Couldn’t react: Not connected.', more: null })
  })

  it('folds a long text it doesn’t know, whole', () => {
    const text = `This profile has Codex native compaction turned off. ${'To let OpenAI compact long chats, run a command. '.repeat(3)}`.trim()
    expect(noticeWords({ text })).toMatchObject({ line: 'Message from Hermes', more: { paragraphs: [text], ask: null } })
    expect(noticeWords({ text: 'Stopped' })).toEqual({ line: 'Stopped', more: null })
  })

  it('cuts a long credit line at its first dot', () => {
    const text = '✕ Included usage paused · your subscription payment failed · update your card, or add credits in /billing topup to keep going'
    expect(noticeWords({ text })).toMatchObject({ line: 'Included usage paused', more: { paragraphs: [text.slice(2)] } })
  })

  it('tells the main Bot whose problem it is', () => {
    const bot = { id: 'agent:forge', kind: 'agent', name: 'Forge', profile: 'forge' } as unknown as Parameters<typeof noticeRequest>[1]
    expect(noticeRequest('Fix it.', bot)).toContain('Forge (Hermes profile `')
    expect(noticeRequest('Fix it.', null)).toBe('Fix it.')
  })
})

describe('notices in a chat', () => {
  const show = (state: ThreadState, text: string, more: Record<string, unknown> = {}) => state.apply(event('notification.show', { text, key: text, kind: 'sticky', ...more }))

  it('joins plugin updates in a row, oldest version to newest', () => {
    const state = new ThreadState()
    show(state, updates('google (a → b), weixin (k → l)'))
    show(state, updates('google (b → c), qqbot (x → y)'))
    show(state, updates('google (c → d)'))
    expect(texts(state)).toEqual([updates('google (a → d), weixin (k → l), qqbot (x → y)')])
    expect(state.items[0].id).toBe(0)
  })

  it('keeps updates apart once something was said between them', () => {
    const state = new ThreadState()
    show(state, updates('google (a → b)'))
    state.showCommand('Hello')
    show(state, updates('google (b → c)'))
    expect(texts(state)).toEqual([updates('google (a → b)'), 'Hello', updates('google (b → c)')])
    expect(joinPluginUpdates(state.items)).toBe(state.items)
  })

  it('joins the ones an offline copy holds', () => {
    const items = ['a → b', 'b → c'].map((versions, id) => ({ id, content: { kind: 'notice', text: updates(`google (${versions})`) }, rowId: null, reactions: [], date: 1 }))
    expect(texts(ThreadState.fromCache({ items, nextId: 2 }))).toEqual([updates('google (a → c)')])
  })

  it('keeps the low disk question behind its line', () => {
    const state = new ThreadState()
    show(state, '⚠ Low disk (3.1 GB free) · /autoprune on|off|later', { detail: 'Low disk space: 3.1 GB free of 460 GB.\nAuto-prune is off.' })
    const content = state.items[0].content
    expect(content.kind === 'notice' && noticeWords(content)).toMatchObject({ line: 'Low disk space on the gateway: 3.1 GB free', more: { paragraphs: ['Low disk space: 3.1 GB free of 460 GB.\nAuto-prune is off.'] } })
  })

  it('doesn’t keep one that leaves by itself for offline', () => {
    const state = new ThreadState()
    show(state, 'Stays')
    show(state, '✓ Credit access restored', { kind: 'ttl', ttl_ms: 8000 })
    expect(texts(state)).toHaveLength(2)
    expect(state.trimmed(50).items).toHaveLength(1)
  })

  it('puts a failed reply’s long error behind a line', () => {
    const state = new ThreadState()
    state.sendLocally('Hi')
    const error = `API call failed: ${'x'.repeat(200)}`
    state.apply(event('message.complete', { status: 'error', text: error }))
    expect(state.items.at(-1)?.content).toEqual({ kind: 'notice', text: 'The reply failed.', detail: error })
  })
})
