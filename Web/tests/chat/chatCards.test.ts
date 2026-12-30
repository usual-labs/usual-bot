/**
 * Answered
 * approvals folding into a line, the Always-allow list, plugin cards and the Bot's live reactions,
 * and a reply that asks you to do a step on the Bot's computer. Also how an approval card is read
 * and which keys answer it.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { approvalKeyChoice } from '@/features/composer/approvalKeys'
import type { GatewayHTTP } from '@/gateway/http'
import type { AnsweredApproval } from '@/model/chat/answeredApproval'
import { allowPatterns, AlwaysAllowList, withoutRule } from '@/model/chat/alwaysAllowList'
import { allExchanges } from '@/model/chat/botTalk'
import { gatewayTurnPreview } from '@/model/chat/gatewayTurn'
import { pluginName } from '@/model/chat/pluginCard'
import { parseApproval } from '@/model/chat/prompts'
import { ThreadState } from '@/model/chat/threadState'
import { type HistoryMessage, parseHistory } from '@/model/chat/transcriptItem'
import { askingSentence, computerAskIn } from '@/model/screen/computerAsk'

const event = (type: string, payload: Record<string, unknown>) => ({ type, session_id: 'live-1', payload }) as unknown as GatewayEvent
const message = (role: string, text?: string, more: Partial<HistoryMessage> = {}): HistoryMessage => ({ role, ...(text === undefined ? {} : { text }), reactions: [], ...more })
const lines = (state: ThreadState) => state.items.flatMap((item) => (item.content.kind === 'approvals' ? [item.content.answers] : []))
const answer = (command: string, choice: AnsweredApproval['choice']): AnsweredApproval => ({ command, choice })

describe('answered approvals', () => {
  it('are kept as one item a turn', () => {
    const state = new ThreadState()
    state.sendLocally('Ship it')
    state.addAnswered(answer('npm test', 'once'))
    state.addNotice('Working')
    state.addAnswered(answer('rm -rf dist', 'deny'))
    state.addAnswered(answer('npm run build', 'session'))
    expect(lines(state).map((line) => line.map((each) => each.command))).toEqual([['npm test', 'rm -rf dist', 'npm run build']])
  })

  it('start a new line with a new message, or a turn from elsewhere', () => {
    const state = new ThreadState()
    state.sendLocally('One')
    state.addAnswered(answer('npm test', 'once'))
    state.sendLocally('Two')
    state.addAnswered(answer('npm test', 'deny'))
    expect(lines(state)).toEqual([[answer('npm test', 'once')], [answer('npm test', 'deny')]])

    state.endTurnLocally()
    // A turn another device started, with nothing here that starts it yet.
    state.beginTurn()
    state.addAnswered(answer('npm run build', 'deny'))
    expect(lines(state).at(-1)).toEqual([answer('npm run build', 'deny')])
  })
})

describe('approval cards', () => {
  const request = (params: Record<string, unknown>) => parseApproval({ id: 'p1', method: 'approval', params: { session_id: 's', ...params } })

  it('read what they ask about from the gateway', () => {
    expect(request({ command: 'npm test', choices: ['once', 'session', 'always', 'deny'] })).toMatchObject({ kind: 'command', command: 'npm test' })
    expect(request({ kind: 'access', path: '~/Projects/site', access: 'read_write', risk: 'It can change files there.' })).toMatchObject({
      kind: 'folder',
      command: '~/Projects/site',
      readWrite: true,
      description: 'It can change files there.'
    })
    expect(request({ kind: 'network', host: 'api.example.com' })).toMatchObject({ kind: 'site', command: 'api.example.com', choices: ['once', 'deny'] })
  })

  it('take Return and 1 as Allow once and 2 as Don’t allow, and nothing wider', () => {
    const press = (key: string, more: Record<string, unknown> = {}) => ({ key, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, isComposing: false, ...more })
    const all = ['once', 'session', 'always', 'deny'] as const
    expect(approvalKeyChoice(press('Enter'), true, all)).toBe('once')
    expect(approvalKeyChoice(press('1'), true, all)).toBe('once')
    expect(approvalKeyChoice(press('2'), true, all)).toBe('deny')
    expect(approvalKeyChoice(press('3'), true, all)).toBeNull()
    expect(approvalKeyChoice(press('4'), true, all)).toBeNull()
    // The box's own: words in it, a modifier, or an input method's Return.
    expect(approvalKeyChoice(press('Enter'), false, all)).toBeNull()
    expect(approvalKeyChoice(press('Enter', { shiftKey: true }), true, all)).toBeNull()
    expect(approvalKeyChoice(press('Enter', { isComposing: true }), true, all)).toBeNull()
    expect(approvalKeyChoice(press('Enter', { keyCode: 229 }), true, all)).toBeNull()
    expect(approvalKeyChoice(press('Enter'), true, ['deny'])).toBeNull()
  })
})

/** A gateway's `/api/config` as a test sets it, with every call it was sent. */
function scriptedConfig(answer: (method: string) => unknown) {
  const requests: { path: string; method: string; body?: unknown }[] = []
  const http = (async (path: string, init?: { method?: string; body?: unknown }) => {
    const method = init?.method ?? 'GET'
    requests.push({ path, method, body: init?.body })
    const result = answer(method)
    if (result instanceof Error) throw result
    return result
  }) as GatewayHTTP
  return { requests, list: new AlwaysAllowList('ops team', () => http) }
}

describe('the Always-allow list', () => {
  it('only ever narrows on a removal', () => {
    expect(withoutRule('b', ['a', 'b', 'c'])).toEqual(['a', 'c'])
    expect(withoutRule('z', ['a', 'b'])).toBeNull()
    expect(withoutRule('a', ['a', 'a'])).toEqual([])
  })

  it('reads a list that isn’t all strings as none, and the old one-string form as neither', () => {
    expect(allowPatterns({ command_allowlist: ['rm', 'podman *'] })).toEqual(['rm', 'podman *'])
    expect(allowPatterns({ command_allowlist: ['rm', 3] })).toEqual([])
    expect(allowPatterns({})).toEqual([])
    // Hermes still honours this form, so it mustn't read as none.
    expect(allowPatterns({ command_allowlist: '[rm]' })).toBeNull()
  })

  it('never writes the old form', async () => {
    const { list, requests } = scriptedConfig((method) => (method === 'PUT' ? {} : { command_allowlist: '[rm, podman *]' }))
    await list.refresh()
    expect(list.phase).toBe('ready')
    expect(list.isOldFormat).toBe(true)
    expect(list.rules).toEqual([])
    expect(await list.remove('rm')).toBe(false)
    expect(requests.some((request) => request.method === 'PUT')).toBe(false)
  })

  it('sends back the fresh list without the rule', async () => {
    // A rule Hermes saved since the page loaded is on the fresh read.
    const { list, requests } = scriptedConfig((method) => (method === 'PUT' ? { ok: true } : { command_allowlist: ['rm', 'podman *', 'docker compose up -d'], model: 'x' }))
    await list.refresh()
    expect(requests[0].path).toBe('/api/config?profile=ops%20team&include_defaults=false')
    expect(list.rules).toEqual(['rm', 'podman *', 'docker compose up -d'])
    expect(await list.remove('rm')).toBe(true)
    expect(requests.at(-1)).toEqual({ path: '/api/config?profile=ops%20team', method: 'PUT', body: { config: { command_allowlist: ['podman *', 'docker compose up -d'] }, profile: 'ops team' } })
    expect(list.rules).toEqual(['podman *', 'docker compose up -d'])
  })

  it('writes nothing for a rule already gone, and says why a removal was refused', async () => {
    const gone = scriptedConfig(() => ({ command_allowlist: ['rm'] }))
    await gone.list.refresh()
    expect(await gone.list.remove('podman *')).toBe(true)
    expect(gone.requests.some((request) => request.method === 'PUT')).toBe(false)

    const refused = scriptedConfig((method) => (method === 'PUT' ? new Error('Managed config') : { command_allowlist: ['rm'] }))
    await refused.list.refresh()
    expect(await refused.list.remove('rm')).toBe(false)
    expect(refused.list.problem?.startsWith('Couldn’t remove “rm”')).toBe(true)
    expect(refused.list.rules).toEqual(['rm'])
  })
})

describe('plugin cards', () => {
  const line = '[pr-watch posted a card 3f9a2c41d07be85e]'

  it('show a stored card’s words, not the model’s line', () => {
    const history = parseHistory([
      {
        role: 'user',
        text: line,
        display_kind: 'plugin_card',
        row_id: 12,
        display_metadata: { display_text: 'Checks passed.', plugin_card: { plugin_id: 'pr-watch', card_id: 'pr-214', directive: { name: 'pr-status', attrs: { pr: '214' } } } }
      }
    ])
    expect(ThreadState.fromHistory(history, false).items.map((item) => item.content)).toEqual([{ kind: 'pluginCard', plugin: 'pr-watch', text: 'Checks passed.' }])
    const bare = ThreadState.fromHistory([message('user', line, { displayKind: 'plugin_card' })], false)
    expect(bare.items.map((item) => item.content)).toEqual([{ kind: 'notice', text: 'pr-watch posted a card' }])
  })

  it('are added as they arrive, with their directive left alone', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Done.')], false)
    state.apply(event('plugin.card', { plugin_id: 'platforms/pr-watch', card_id: 'pr-214', text: 'Checks passed.', directive: { name: 'pr-status' }, unknown: true }))
    expect(state.items.at(-1)?.content).toEqual({ kind: 'pluginCard', plugin: 'platforms/pr-watch', text: 'Checks passed.' })
    expect(pluginName('platforms/pr-watch')).toBe('pr-watch')
    expect(state.isRunning).toBe(false)
    // Nothing to show: nothing added.
    state.apply(event('plugin.card', { plugin_id: 'pr-watch', card_id: 'x', text: '  ' }))
    expect(state.items).toHaveLength(2)
  })

  it('name the plugin in the sidebar', () => {
    expect(gatewayTurnPreview(line)).toBe('pr-watch posted a card')
    // The roster's preview is cut at 80 characters.
    expect(gatewayTurnPreview('[pr-watch posted a card 3f9a')).toBe('pr-watch posted a card')
    expect(gatewayTurnPreview('[two words posted a card x]')).toBeNull()
  })

  it('close another Bot’s exchange', () => {
    const items = ThreadState.fromHistory(
      [
        message('user', 'Message from 🤖 Atlas (@atlas): Start the trial.', { displayKind: 'internal_notification' }),
        message('assistant', 'Started.'),
        message('user', line, { displayKind: 'plugin_card', displayText: 'Checks passed.' })
      ],
      false
    ).items
    expect(allExchanges(items).map((exchange) => [exchange.start, exchange.end])).toEqual([[0, 2]])
  })
})

describe('the Bot’s live reactions', () => {
  const reaction = (rowId: number, emoji: string | null) => event('message.reaction', { row_id: rowId, role: 'user', reactions: emoji === null ? [] : [{ emoji, author: 'agent' }] })

  it('land on their row, and go when taken back', () => {
    const state = ThreadState.fromHistory(parseHistory([{ role: 'user', text: 'Ship it', row_id: 41 }, { role: 'assistant', text: 'Shipped.', row_id: 42 }]), false)
    state.apply(reaction(41, '👍'))
    expect(state.items[0].reactions).toEqual([{ emoji: '👍', byAgent: true }])
    state.apply(reaction(41, null))
    expect(state.items[0].reactions).toEqual([])
  })

  it('give a message sent here its row, when it’s certain which', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    state.sendLocally('Ship it')
    state.apply(reaction(8, '👀'))
    expect(state.items.at(-1)).toMatchObject({ rowId: 8, reactions: [{ emoji: '👀', byAgent: true }] })
    // A row nothing here matches waits for the chat's next load.
    state.apply(reaction(3, '❤️'))
    expect(state.items.at(-1)?.reactions).toEqual([{ emoji: '👀', byAgent: true }])

    // `messages_back: 1` aims at A; B mustn't take A's row, or Edit on B would cut from A.
    const two = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    two.sendLocally('A')
    two.sendLocally('B')
    two.apply(reaction(8, '😂'))
    expect(two.items.every((item) => item.reactions.length === 0)).toBe(true)
    expect(two.items.slice(-2).every((item) => item.rowId === null)).toBe(true)
  })

  const ended = (rows: number[], prompt = rows[0], text = 'Done.') =>
    event('message.complete', { text, status: 'complete', persisted_turn: { row_ids: rows, complete: false, user_row_id: prompt, user_row_ids: rows } })
  const yours = (state: ThreadState) => state.items.filter((item) => item.content.kind === 'user').map((item) => [item.rowId, item.reactions.map((each) => each.emoji).join('')])

  it('land on the second message sent here, and on an earlier one', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    state.sendLocally('I had some rental in December')
    state.apply(ended([8]))
    state.sendLocally('Thanks')
    state.apply(reaction(11, '👍'))
    state.apply(reaction(8, '😂'))
    // It reacted instead of replying.
    state.apply(ended([11], 11, 'NO_REPLY'))
    expect(yours(state)).toEqual([[8, '😂'], [11, '👍']])
  })

  it('wait for the turn’s end when you wrote more while it ran', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    state.sendLocally('A')
    state.steerLocally('B')
    state.apply(reaction(9, '👍'))
    expect(yours(state)).toEqual([[null, ''], [null, '']])
    state.apply(ended([8, 9]))
    expect(yours(state)).toEqual([[8, ''], [9, '👍']])
  })

  it('aren’t held back by a command that never gets a row', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    state.showCommand('/usage')
    state.sendLocally('A')
    state.apply(ended([8]))
    state.sendLocally('B')
    state.apply(reaction(10, '👍'))
    expect(yours(state)).toEqual([[null, ''], [8, ''], [10, '👍']])
  })

  it('leave your message alone when the row is another’s', () => {
    // An older message than any shown here.
    const old = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    old.sendLocally('A')
    old.apply(reaction(3, '👍'))
    expect(yours(old)).toEqual([[null, '']])
    // A widget's hidden prompt began this turn, right after a message that failed.
    old.apply(event('message.complete', { text: 'No key.', status: 'error' }))
    old.beginTurn()
    old.apply(event('message.complete', { text: 'Done.', status: 'complete', persisted_turn: { row_ids: [9, 10], complete: false, user_row_id: 9 } }))
    expect(yours(old)).toEqual([[null, '']])
    // Your answer to its question shows as yours, and Hermes has no row for it.
    const asked = ThreadState.fromHistory([], false)
    asked.sendLocally('A')
    asked.steerLocally('Blue')
    asked.apply(ended([1]))
    expect(yours(asked)).toEqual([[1, ''], [null, '']])
  })

  it('aren’t put on your message when a card came after it', () => {
    const state = ThreadState.fromHistory([message('assistant', 'Hi', { rowId: 7 })], false)
    state.sendLocally('A')
    state.apply(event('plugin.card', { plugin_id: 'pr-watch', card_id: 'c', text: 'Checks passed.' }))
    // The Bot's default reaction is on the card's row: A stays as it was.
    state.apply(reaction(9, '👍'))
    expect(state.items[1]).toMatchObject({ rowId: null, reactions: [] })
  })
})

describe('a reply asking for a step on the Bot’s computer', () => {
  const ask = 'I opened the booking page. It wants you to sign in before it saves anything. Then tell me.'
  const chat = (tools: string[], reply: string, running = false) =>
    ThreadState.fromHistory([message('user', 'Book it'), ...tools.map((name) => message('tool', undefined, { name, context: 'x' })), message('assistant', reply)], running)
  const askIn = (state: ThreadState) => computerAskIn(state.items, state.isRunning)

  it('is one after using the screen', () => {
    expect(askIn(chat(['computer_use'], ask))?.why).toBe('It wants you to sign in before it saves anything.')
    expect(askIn(chat(['browser_click'], ask))).not.toBeNull()
  })

  it('isn’t one without the screen, without the words, or while running', () => {
    expect(askIn(chat(['terminal'], ask))).toBeNull()
    expect(askIn(chat(['computer_use'], 'Booked for Thursday at 19:00.'))).toBeNull()
    expect(computerAskIn(chat(['computer_use'], ask).items, true)).toBeNull()
  })

  it('isn’t one for words inside other words, or a report', () => {
    for (const reply of [
      'I finished designing the header.',
      'I’m assigning the tasks now.',
      'Pushed e2fa31c to the branch.',
      'Your login worked.',
      'The payment is due on Friday.',
      'I used your login to finish the checkout.',
      'You’re signed in now, and the order is placed.'
    ]) {
      expect(askingSentence(reply), reply).toBeNull()
    }
    expect(askingSentence('Could you confirm the payment on my screen?')).not.toBeNull()
    expect(askingSentence('Please log in, then I’ll carry on.')).not.toBeNull()
  })

  it('stays skipped when the reply is reloaded with another date', () => {
    const reloaded = ThreadState.fromHistory(
      [message('user', 'Book it', { timestamp: 1000 }), message('tool', undefined, { name: 'computer_use', context: 'x' }), message('assistant', ask, { timestamp: 2000 })],
      false
    )
    expect(askIn(chat(['computer_use'], ask))?.id).toBe(askIn(reloaded)?.id)
  })

  it('doesn’t count an earlier turn’s screen', () => {
    const state = ThreadState.fromHistory(
      [message('user', 'Look'), message('tool', undefined, { name: 'computer_use', context: 'x' }), message('assistant', 'Done.'), message('user', 'Now what?'), message('assistant', ask)],
      false
    )
    expect(askIn(state)).toBeNull()
  })
})
