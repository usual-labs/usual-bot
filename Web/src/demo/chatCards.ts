/**
 * Port of HermesKit/Stores/DemoApprovals.swift, Demo+Failures.swift, Demo+Helpers.swift,
 * Demo+ReplyTimes.swift and Demo+Home.swift's Errands: the chat cards in the demo.
 *
 * Work: Forge asked three times this turn (one allowed for the chat, one denied), which fold into one
 * line, waits on a command and a folder behind it, and has Always-allow rules; Ops shows what you
 * allowed in its chat, has two helpers at work and a third finished, and its reply has run 84 s;
 * Atlas's and Forge's newest replies say how long they took; Forge asks in the launch room too.
 * Home: a turn ends without a whole reply one way each (Hermes, Pantry, Garden, Travel, Post,
 * Music), and Errands asks you to its computer.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { demoTranscriptAdditions } from '@/demo/chats'
import { demoProviders } from '@/demo/profileUsage'
import { type DemoContext, registerDemo } from '@/demo/registry'
import { launchRoom } from '@/demo/work'
import { gatewayAllowLists } from '@/model/chat/alwaysAllowList'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ApprovalPrompt } from '@/model/chat/prompts'
import { type ReplyStep, startClock } from '@/model/chat/replyTime'
import { demoHelperOutput } from '@/model/chat/threadHelpers'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage, ToolStep } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomContactId } from '@/model/rooms/room'
import { parseRoomApproval } from '@/model/rooms/roomApproval'

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 'sample', payload }) as unknown as GatewayEvent

// MARK: - Reply times

/**
 * Times the newest replies that came after tool calls, newest first, one total each: a moment's
 * thinking first, then the calls sharing the rest, longer ones later. History has no times, so a demo
 * chat built from it would show none.
 */
function addReplyTimes(state: ThreadState, totals: number[]) {
  let calls: ToolStep[] = []
  const replies: { id: number; calls: ToolStep[] }[] = []
  for (const item of state.items) {
    const content = item.content
    if (content.kind === 'user' || content.kind === 'botMessage') calls = []
    else if (content.kind === 'activity') calls = [...calls, ...content.steps]
    else if (content.kind === 'assistant') {
      if (calls.length > 0) replies.push({ id: item.id, calls })
      calls = []
    }
  }
  const times = { ...state.replyTimes }
  replies
    .reverse()
    .slice(0, totals.length)
    .forEach((reply, index) => {
      const total = totals[index]
      const thinking = Math.round(total * 0.2)
      const weights = reply.calls.map((_, at) => at + 1)
      const share = (total - thinking - 2) / weights.reduce((sum, weight) => sum + weight, 0)
      const steps: ReplyStep[] = [
        { id: 'thinking-0', seconds: thinking, failed: false },
        ...reply.calls.map((call, at) => ({ id: call.id, tool: { name: call.name, context: call.context }, seconds: Math.round(share * weights[at] * 10) / 10, failed: call.state === 'failed' }))
      ]
      times[reply.id] = { steps, seconds: total }
    })
  state.replyTimes = times
}

// MARK: - Approvals

/** Forge's Always-allow rules, as its `command_allowlist` would hold them: a glob, a command, and one of Hermes's rule names. */
const forgeRules = ['pnpm --filter web *', 'docker compose up -d', 'script execution via heredoc']

const forgeFolder: ApprovalPrompt = {
  id: 'demo-folder',
  sessionId: 'sample',
  command: '~/Projects/launch-site',
  description: 'Forge could change or delete any file in this folder.',
  choices: ['once', 'always', 'deny'],
  kind: 'folder',
  readWrite: true
}

/** Forge waiting on a command in the launch room (`groups.state` → `pending_actions`). */
const roomApproval = {
  kind: 'approval',
  member_id: 'forge',
  task_id: 'demo-room-task',
  execution_generation: 1,
  request_id: 'demo-room-approval',
  session_id: 'demo-room-forge',
  approval: { command: 'git push origin launch/search-flag', description: 'Pushes to a shared branch', choices: ['once', 'deny'] }
}

// MARK: - Helpers

demoHelperOutput.set(
  'demo-logs',
  `$ du -sh /var/log/* | sort -h | tail -5
212M  /var/log/syslog.1
1.4G  /var/log/nginx
3.1G  /var/log/journal
9.8G  /var/log/postgresql

The Postgres logs are most of it. Checking how far back they go before suggesting
what to delete.`
)
demoHelperOutput.set(
  'demo-postgres',
  `Reading postgresql.conf.

log_min_duration_statement = 0 is set, so every statement is logged. That is why
the logs grow by about 600 MB a day.`
)

/** Ops, busy finding what fills db-1's disk, has handed two parts of it to helpers still at work, and a third has finished. */
function showOpsHelpers(state: ThreadState, now: number) {
  const ago = (seconds: number) => (now - seconds * 1000) / 1000
  state.live.adoptHelpers(
    [
      { subagent_id: 'demo-logs', goal: 'Size up /var/log on db-1', status: 'running', model: 'claude-haiku-5-5', started_at: ago(190), accepting_steer: true },
      { subagent_id: 'demo-postgres', goal: 'Find out why the Postgres logs grow so fast', status: 'running', model: 'claude-haiku-5-5', started_at: ago(75), accepting_steer: true }
    ],
    now
  )
  const docker = { subagent_id: 'demo-docker', goal: 'List Docker images nothing uses', model: 'claude-haiku-5-5' }
  state.apply(event('subagent.tool', { subagent_id: 'demo-logs', tool_name: 'terminal', tool_preview: 'du -sh /var/log/postgresql/*' }), now)
  state.apply(event('subagent.tool', { subagent_id: 'demo-postgres', tool_name: 'read_file', tool_preview: 'postgresql.conf' }), now)
  state.apply(event('subagent.start', docker), now)
  state.apply(event('subagent.complete', { ...docker, status: 'completed', duration_seconds: 48 }), now)
  // Its reply has been running a while, so the working line says how long. Its start wasn't seen, so it gets no finished line.
  state.replyClock = startClock(now - 84_000, true)
}

// Added with each chat's transcript, so they stay once its long history loads (`showChat`).
demoTranscriptAdditions.set('atlas', (state) => addReplyTimes(state, [38, 71]))
demoTranscriptAdditions.set('forge', (state) => {
  addReplyTimes(state, [46, 132])
  state.addAnswered({ command: 'pnpm --filter web test', choice: 'once', subject: 'command' })
  state.addAnswered({ command: 'pnpm --filter web build', choice: 'session', subject: 'command' })
  state.addAnswered({ command: 'git push --force origin main', choice: 'deny', subject: 'command' })
})
demoTranscriptAdditions.set('ops', (state) => showOpsHelpers(state, Date.now()))

function showWork(model: GatewayModel, context: DemoContext) {
  gatewayAllowLists(model).demoRules = new Map([['forge', forgeRules]])
  const forge = model.thread('forge')
  forge.approvals = [...forge.approvals, forgeFolder]
  // Its build, allowed for the rest of the chat above (`demoTranscriptAdditions`).
  forge.allowedInChat = ['pnpm --filter web build']
  forge.announcedRequests.add(forgeFolder.id)
  forge.update()
  // You allowed Ops's disk checks for the rest of its chat, so the line over its box shows.
  const ops = model.thread('ops')
  ops.allowedInChat = ['ssh db-1 du -sh /var/*']
  ops.update()
  const room = model.room(roomContactId(launchRoom(context).id))
  const approval = parseRoomApproval(roomApproval)
  if (room && approval) {
    room.approvals = [approval]
    room.update()
  }
}

// MARK: - Home: failures and the computer

/** Your message, then the turn failing as `payload` says. */
function fail(state: ThreadState, text: string, payload: Record<string, unknown>, streamed?: string) {
  state.sendLocally(text)
  state.apply(event('message.start'))
  if (streamed) state.apply(event('message.delta', { text: streamed }))
  state.apply(event('message.complete', payload))
}

interface Failed {
  provider?: string
  label?: string
  model?: string
  retryable?: boolean
  extra?: Record<string, unknown>
  partial?: boolean
  reason?: string
  billing?: Record<string, unknown>
}

/** Each is the `message.complete` Hermes sends. */
function failed(code: string, layer: string, error: string, options: Failed = {}) {
  const { provider = 'anthropic', label = 'Anthropic', model = 'claude-haiku-5-5', retryable = false, extra = {}, partial = false, reason, billing } = options
  return {
    status: 'error',
    error,
    recoverable: true,
    failure_reason: reason ?? code,
    error_surface: { layer, code, retryable, provider, provider_label: label, model, ...extra },
    // Hermes stored your message, so Try Again takes it back first.
    persisted_turn: { row_ids: [], complete: false, user_row_id: 1 },
    ...(partial ? { partial: true } : {}),
    ...(billing ? { billing } : {})
  }
}

export const errandsAsk = 'The grocer’s checkout wants you to sign in and confirm the payment before it places the order.'

function errandsChat(context: DemoContext): HistoryMessage[] {
  const at = (minutes: number) => context.ago(minutes) / 1000
  return [
    { role: 'user', text: 'Order the shopping list from the grocer for Saturday morning.', timestamp: at(11), reactions: [] },
    { role: 'tool', name: 'browser_navigate', context: 'grocer.example.com', reactions: [] },
    { role: 'tool', name: 'computer_use', context: 'click “Checkout”', reactions: [] },
    {
      role: 'assistant',
      text: `Everything on the list is in the basket, and Saturday 9:00–10:00 is held. ${errandsAsk} Take over on my computer, then tell me to carry on.`,
      timestamp: at(6),
      reactions: []
    }
  ]
}

/** A Home chat as it now stands: the one it showed, or a fresh one. */
function homeChat(model: GatewayModel, id: string, context: DemoContext, history: HistoryMessage[] = []): ChatThread {
  const thread = model.thread(id)
  if (thread.phase !== 'ready') thread.showDemoChat(ThreadState.fromHistory(history, false))
  // So Switch Model has a list.
  thread.model = { name: 'claude-haiku-5-5', provider: 'anthropic', reasoning: 'medium' }
  thread.modelProviders = demoProviders(context.now).map((provider) => ({ ...provider, withoutReasoning: [] }))
  return thread
}

/** Turns that ended without a whole reply, one way each, so every failure card shows. */
function showHome(model: GatewayModel, context: DemoContext) {
  const chats: [string, (state: ThreadState) => void][] = [
    ['default', (state) => fail(state, 'Is the living room at 21° yet?', failed('overloaded', 'provider', 'HTTP 529: Overloaded. Please try again shortly.', { retryable: true }))],
    [
      'pantry',
      (state) =>
        fail(
          state,
          'Add oat milk and coriander to the shopping list.',
          failed('auth', 'auth', 'HTTP 401: the OpenAI sign-in has expired or was revoked', { provider: 'openai-codex', label: 'OpenAI Codex', model: 'gpt-5.5-codex', extra: { auth_kind: 'oauth' } })
        )
    ],
    [
      'garden',
      (state) =>
        fail(
          state,
          'Will it frost tonight? What should I cover?',
          failed('truncated', 'provider', 'The model stopped at its output limit.', { retryable: true, partial: true }),
          'Frost tonight: cover the lemon tree. The low is −2° around 4:00, so bring the basil in too, and'
        )
    ],
    [
      'travel',
      (state) =>
        fail(
          state,
          'Find me a train to Lyon on Friday morning.',
          failed('billing', 'billing', 'HTTP 402: insufficient credits', {
            provider: 'openrouter',
            label: 'OpenRouter',
            model: 'x-ai/grok-5',
            billing: { provider: 'openrouter', provider_label: 'OpenRouter', model: 'x-ai/grok-5', billing_url: 'https://openrouter.ai/settings/credits', is_nous: false, message: 'OpenRouter says this key has run out of credit.' }
          })
        )
    ],
    ['post', (state) => fail(state, 'Did the parcel from Berlin arrive?', failed('model_not_found', 'provider', 'HTTP 404: model ‘claude-haiku-4’ not found', { model: 'claude-haiku-4' }))],
    // Anthropic's weekly plan limit, lifting in 40 minutes, as Hermes sends it: a billing failure with a billing block, told apart by its code.
    [
      'music',
      (state) =>
        fail(
          state,
          'Make a playlist for Sunday’s dinner.',
          failed('usage_window', 'billing', 'HTTP 429: weekly usage limit reached for this plan', {
            retryable: true,
            extra: { resets_at: (context.now + 40 * 60_000) / 1000 },
            reason: 'billing',
            billing: { provider: 'anthropic', provider_label: 'Anthropic', model: 'claude-haiku-5-5', billing_url: 'https://claude.ai/settings/billing', is_nous: false, message: 'Anthropic’s weekly limit for this plan is used up.' }
          })
        )
    ]
  ]
  for (const [id, failing] of chats) {
    const thread = homeChat(model, id, context)
    failing(thread.state)
    if (id === 'default') thread.lostTurns = [{ id: 'demo-lost', text: 'Turn the porch light on at sunset every day this week.', generation: null }]
    thread.update()
  }
  // Errands filled the basket on its computer and stopped at the shop's sign-in, so its chat asks you to the computer.
  homeChat(model, 'errands', context, errandsChat(context)).update()
}

registerDemo((model, context) => (context.scene === 'home' ? showHome(model, context) : showWork(model, context)))
