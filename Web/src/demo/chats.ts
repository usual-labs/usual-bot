/**
 * Port of HermesKit/Stores/Demo.swift's `threads` and `room`, Demo+Home.swift's `threads` and
 * DemoChats: the demo's transcripts. Forge waits on an approval, Scribe on a question and two apps,
 * Ledger on a sudo password, a key and three vault prompts; Ops is in the middle of a reply, with a
 * queue, a goal and two background tasks; Atlas has a side question answered. Every chat answers
 * what you send with a scripted reply (`threadDemo.ts`).
 *
 * The long chats (Forge's, Ops's, Scribe's and Tutor's earlier history) are real ones, anonymized,
 * copied from HermesKit's DemoChats by `scripts/demo-chats.mjs`. They're large, so they load after
 * the first paint and go in front of what the chat already shows.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { atlasChat, dated, diskTurn, forgeChat, heldQueueChat, heldQueueMessages, ledgerEarlier, opsChat, pricingReply, voiceMemoTurn, homeChats } from '@/demo/chatScenes'
import { addDemoSources, richRepliesTurn, tappableTextTurn } from '@/demo/richReplies'
import { demoDocuments, demoMedia } from '@/demo/media'
import { picturesTurn } from '@/demo/pictures'
import { demoProviders } from '@/demo/profileUsage'
import { demoRoomFiles, keepDemoRoomFiles } from '@/demo/roomFiles'
import { type DemoContext, registerDemo, transformDemoHistory } from '@/demo/registry'
import { markupTurn, pasteTurn, voiceNoteTurn } from '@/demo/sending'
import { clearDemoDisk } from '@/demo/widgets'
import { launchRoom, opsTask, tutorReply } from '@/demo/work'
import { parseTarget, type ConnectionTarget } from '@/model/apps/connectionTarget'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ChatUsage } from '@/model/chat/chatModel'
import { makeGoal } from '@/model/chat/goal'
import type { SlashCommand } from '@/model/chat/slashCommand'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomContactId } from '@/model/rooms/room'
import { nameRoomMembers } from '@/model/rooms/roomCalls'
import { roomSettings } from '@/model/rooms/roomSettings'

const commands: SlashCommand[] = [
  { name: '/web-research', description: 'Search the web and summarise sources with links', kind: 'skill' },
  { name: '/release-notes', description: 'Draft release notes from merged pull requests', kind: 'skill' },
  { name: '/postgres-migrations', description: 'Write and check safe database migrations', kind: 'skill' },
  { name: '/btw', description: 'Ask a side question without interrupting', kind: 'command' },
  { name: '/reasoning', description: 'Show or set how hard the Bot thinks', kind: 'command' },
  { name: '/status', description: 'Show session, model and token status', kind: 'command' },
  { name: '/usage', description: 'Show token usage and cost for this session', kind: 'command' },
  { name: '/retry', description: 'Send your last message again', kind: 'command' },
  { name: '/undo', description: 'Remove the last exchange', kind: 'command' },
  { name: '/compress', description: 'Summarise the conversation to free context', kind: 'command' }
]

const usage = (used: number, percent: number, input: number, output: number, calls: number, compressions = 0): ChatUsage => ({
  context: { used, max: 200_000, percent, estimated: false },
  input,
  output,
  calls,
  compressions
})

/** Each named in full: the phone's bundler (Mobile/) can't work an import's path out as it runs. */
const longChats = {
  forge: () => import('./chats/forge.json'),
  ops: () => import('./chats/ops.json'),
  scribe: () => import('./chats/scribe.json'),
  tutor: () => import('./chats/tutor.json')
}

type LongChat = keyof typeof longChats

/** A long chat's rows, moved in time so the last one lands at `end` (ms) and the gaps between them stay (`DemoChats.history`). */
async function longHistory(name: LongChat, end: number): Promise<HistoryMessage[]> {
  const loaded = (await longChats[name]()) as { default?: unknown }
  const rows = (loaded.default ?? loaded) as Array<Record<string, unknown>>
  const last = [...rows].reverse().find((row) => typeof row.timestamp === 'number')?.timestamp as number | undefined
  if (last === undefined) return []
  const shift = end / 1000 - last
  return rows.map((row) => ({
    role: String(row.role),
    text: row.text as string | undefined,
    name: row.name as string | undefined,
    context: row.context as string | undefined,
    toolCallId: row.tool_call_id as string | undefined,
    timestamp: typeof row.timestamp === 'number' ? row.timestamp + shift : undefined,
    reactions: [],
    displayKind: row.display_kind as string | undefined,
    args: row.args
  }))
}

/** What other demo files add to a chat's transcript, by Bot ID (`chatCards.ts`): added with `extras`, so it stays once the long history loads. */
export const demoTranscriptAdditions = new Map<string, (state: ThreadState) => void>()

/**
 * Shows `history` in `thread`, then, once the long chat before it has loaded, the two together, if
 * nothing happened in the chat meanwhile. `extras` adds what the transcript shows beyond its history.
 */
function showChat(thread: ChatThread, history: HistoryMessage[], moreState: (state: ThreadState) => void = () => {}, long?: { name: LongChat; end: number }) {
  const extras = (state: ThreadState) => {
    moreState(state)
    demoTranscriptAdditions.get(thread.contactId)?.(state)
  }
  const state = ThreadState.fromHistory(history, false)
  extras(state)
  thread.showDemoChat(state)
  if (!long) return
  const shown = state.items
  void longHistory(long.name, long.end).then(
    (earlier) => {
      if (thread.state.items !== shown || earlier.length === 0) return
      const full = ThreadState.fromHistory([...transformDemoHistory(long.name, earlier), ...history], false)
      extras(full)
      thread.state = full
      thread.transcriptLoad += 1
      thread.update()
    },
    (error) => console.error('[usual-bot] A demo chat didn’t load', error)
  )
}

const target = (name: string, url: string) => parseTarget({ name, kind: 'connector', action: 'connect', state: 'initiated', connect_url: url }) as ConnectionTarget

function showWork(model: GatewayModel, context: DemoContext) {
  const { ago, now } = context
  const thread = (id: string) => model.thread(id)

  // Atlas's question was yesterday and its answer today, so both date labels show.
  // Before it, a reply with a diagram, maths, JSON and links, and the pages its searches found (richReplies.ts).
  showChat(
    thread('atlas'),
    [...dated(richRepliesTurn, ago(1440 + 60), ago(1440 + 52)), ...dated(atlasChat.slice(0, 5), ago(1440 + 20), ago(1440 + 14)), ...dated(atlasChat.slice(5), ago(16), ago(14))],
    // History keeps what a search was for, not what it found.
    addDemoSources
  )
  thread('atlas').sideQuestions = [
    {
      id: 'demo-btw',
      question: 'How many pages does docs search hold today?',
      answer: { kind: 'answered', text: 'About **40,000 pages**, re-indexed nightly. Turbopuffer stores them for ~$6 a month.' }
    }
  ]
  // The outbox: Atlas has a message the gateway turned down, with Retry, Edit and Delete.
  thread('atlas').queue = [
    {
      id: 'demo-not-sent',
      text: 'Can you add the search numbers to Monday’s update?',
      isHeld: false,
      outbox: 'failed',
      failure: 'Too many messages are waiting. Let the Bot catch up first.'
    }
  ]

  const forge = thread('forge')
  // Yesterday: screenshots for the picture viewer (pictures.ts), a log you pasted that went as a file
  // (`pastedText.ts`), and a screenshot you marked up (`markup.ts`).
  showChat(
    forge,
    [...dated(picturesTurn, ago(1440 + 180), ago(1440 + 170)), ...dated(pasteTurn, ago(1440 + 120), ago(1440 + 118)), ...dated(markupTurn, ago(1440 + 40), ago(1440 + 30)), ...dated(forgeChat, ago(6), ago(2))],
    undefined,
    { name: 'forge', end: ago(2 * 1440) }
  )
  forge.approvals = [
    {
      id: 'demo-approval',
      sessionId: 'sample',
      command: 'psql "$STAGING_DATABASE_URL" -f migrations/0042_search_index.sql',
      description: 'Runs a database migration on staging',
      choices: ['once', 'session', 'always', 'deny']
    }
  ]
  // Forge watches the pull request's checks, so the bar above the message box shows a background
  // command and its output.
  forge.runningProcesses = [
    {
      id: 'demo-checks',
      command: 'gh pr checks 214 --watch --interval 30',
      startedAt: ago(4),
      output: [
        'Some checks are still pending',
        '0 failing, 3 successful, 0 skipped, and 2 pending checks',
        '',
        '✓  lint            41s',
        '✓  unit-tests      2m10s',
        '✓  typecheck       58s',
        '*  e2e (chromium)  pending',
        '*  e2e (webkit)    pending'
      ].join('\n')
    }
  ]

  // Forge builds the docs-search index on one branch while a helper writes the fallback's test in a
  // worktree of its own, so the Advanced view shows "2 branches" above the message box.
  const docsRepo = '/home/hermes/code/docs-site'
  forge.branches = [
    { path: docsRepo, branch: 'feat/search-index', repo: docsRepo, workers: [{}] },
    {
      path: docsRepo + '/.worktrees/search-fallback',
      branch: 'test/search-fallback',
      repo: docsRepo,
      workers: [{ subagentId: 'demo-fallback', goal: 'Write a test for the search fallback' }]
    }
  ]

  const ops = thread('ops')
  const opsHistory = [
    ...dated(opsChat, ago(6 * 60 + 4), ago(6 * 60)),
    ...dated(tappableTextTurn, ago(4 * 60 + 2), ago(4 * 60)),
    ...dated(diskTurn, ago(3 * 60 + 2), ago(3 * 60)),
    ...dated(voiceMemoTurn, ago(5), ago(4))
  ]
  const opsNow = (state: ThreadState) => {
    state.addBackgroundResult('Check last night’s backups on all three servers', 'All three backups finished between 02:10 and 02:40 and **restore-tested** clean.')
    state.sendLocally(opsTask)
    state.apply({ type: 'tool.start', session_id: 'sample', payload: { tool_id: 'demo-du', name: 'terminal', context: 'ssh db-1 du -sh /var/* | sort -h' } } as GatewayEvent)
  }
  showChat(ops, opsHistory, opsNow, { name: 'ops', end: ago(20 * 60) })
  // Two messages wait for Ops to finish, so the queue above the message box shows. The second has a
  // file, which a running reply can't take.
  const retention = { id: 'demo-retention', name: 'retention-policy.md', data: new Blob(['# Retention\n\nKeep 30 days of backups.\n'], { type: 'text/markdown' }) }
  ops.queue = [
    { id: 'demo-queued-1', text: 'Then check the same on db-2.', isHeld: false, admissionId: 'demo' },
    {
      id: 'demo-queued-2',
      text: 'When both are done, write up what to delete and what to keep.',
      isHeld: false,
      admissionId: 'demo',
      files: [{ kind: 'file', path: '/home/hermes/shared/' + retention.name }],
      originals: [retention]
    }
  ]
  // And Ops is three turns into a goal, which shows above the queue.
  ops.goal = makeGoal('Free 20 GB on db-1 without touching the backups', {
    turnsUsed: 3,
    criteria: ['Leave /var/backups alone'],
    lastCheck: 'The old logs are gone, but only 12 GB is free so far.'
  })
  ops.usage = usage(172_000, 86, 2_340_000, 96_000, 212, 2)
  ops.backgroundTasks = [
    { id: 'demo-bg', task: 'Compare this month’s server costs with last month’s' },
    { id: 'demo-bg2', task: 'Find unused volumes' }
  ]
  ops.demoWidgetAnswered = (prompt) => {
    if (prompt.startsWith('Clear')) clearDemoDisk()
  }

  // Scout's last reply was stopped on Hermes 1.0, and two messages wait, held, behind it: Resume
  // sends them, and so does your next message, which goes after them.
  const scout = thread('scout')
  showChat(scout, dated(heldQueueChat, ago(3 * 1440 + 1), ago(3 * 1440)), (state) => state.addNotice('Stopped'))
  scout.queue = heldQueueMessages.map((text, index) => ({ id: `demo-held-${index + 1}`, text, isHeld: false, admissionId: 'demo' }))
  scout.ownerHoldsQueue = true
  scout.gatewayHoldsQueue = true

  // Scribe's and Tutor's chats are long real ones, anonymized.
  const scribe = thread('scribe')
  showChat(scribe, dated([{ role: 'assistant', text: 'Two headline options for the launch post', reactions: [] }], ago(95), ago(95)), undefined, { name: 'scribe', end: ago(100) })
  scribe.questions = [
    {
      id: 'demo-question',
      sessionId: 'sample',
      questions: [
        {
          id: 'headline',
          text: 'Which headline should lead the launch post?',
          choices: ['Search that keeps up', 'Find anything in your docs', 'Something else'],
          allowsMultiple: false
        }
      ]
    }
  ]
  scribe.showConnection({
    id: 'demo-connect',
    sessionId: 'sample',
    seq: 0,
    deadline: now + 15 * 60_000,
    targets: [target('notion', 'https://hermes.example.com/connect/notion'), target('google_drive', 'https://hermes.example.com/connect/google-drive')],
    suggested: null,
    ending: null
  })
  // Tutor heard a voice note you sent, and its transcript shows under it.
  showChat(thread('tutor'), [...dated(voiceNoteTurn, ago(18 * 60 + 4), ago(18 * 60 + 2)), ...dated([{ role: 'assistant', text: tutorReply, reactions: [] }], ago(18 * 60), ago(18 * 60))], undefined, {
    name: 'tutor',
    end: ago(18 * 60 + 5)
  })

  // Ledger holds the rest of what can need you, so only three Bots do.
  const ledger = thread('ledger')
  showChat(ledger, dated([{ role: 'assistant', text: demoDocuments.ledgerReply, reactions: [] }], ago(26 * 60), ago(26 * 60)))
  // Only its last message, like a chat not loaded yet: searching "Hetzner" opens an older one (Demo+Search.swift).
  ledger.hasFullHistory = false
  ledger.demoFullHistory = [
    ...ledgerEarlier.map((message, index) => ({ ...message, timestamp: (now - 40 * 86_400_000) / 1000 + index * 90 })),
    { role: 'assistant', text: demoDocuments.ledgerReply, timestamp: ago(26 * 60) / 1000, reactions: [] }
  ]
  ledger.secrets = [
    { id: 'demo-sudo', sessionId: 'sample', prompt: { kind: 'sudo', command: 'sudo systemctl restart invoice-worker' } },
    {
      id: 'demo-secret',
      sessionId: 'sample',
      prompt: { kind: 'secret', name: 'STRIPE_API_KEY', message: 'Stripe API key for invoicing', help: 'A restricted key from Stripe’s dashboard, under Developers › API keys.' }
    }
  ]
  ledger.vaultPrompts = [
    { id: 'demo-unlock', sessionId: 'sample', prompt: { kind: 'unlock', backend: 'bitwarden', displayName: 'Bitwarden' } },
    { id: 'demo-save', sessionId: 'sample', prompt: { kind: 'saveLogin', origin: 'https://billing.example.com', site: 'billing.example.com' } },
    { id: 'demo-code', sessionId: 'sample', prompt: { kind: 'code', site: 'billing.example.com' } }
  ]
  // Marked unread from an earlier reply, to come back to: a dot, and opening it goes there.
  ledger.markUnread(ledger.readableItems().find((item) => item.kind === 'assistant') ?? null)

  for (const id of ['atlas', 'forge', 'ops', 'scribe', 'tutor', 'ledger']) {
    const chat = thread(id)
    chat.commands = commands
    // Forge's switched for this chat only, so its menu offers Make Default.
    chat.model = { name: id === 'forge' ? 'claude-opus-5-5' : 'claude-sonnet-5-5', provider: 'anthropic', reasoning: 'medium' }
    chat.modelProviders = demoProviders(now).map((provider) => ({ ...provider, withoutReasoning: provider.slug === 'openrouter' ? ['deepseek/deepseek-v4'] : [] }))
    chat.usage ??= usage(76_000, 38, 412_000, 31_500, 46)
    // Ops, busy all morning, has its prompt cached; the others have gone cold.
    chat.promptCache = { warmUntil: id === 'ops' ? now + 42 * 60_000 : now - 600_000 }
    // Already "alerted", so answering one card doesn't notify about the rest.
    for (const prompt of [...chat.approvals, ...chat.questions, ...chat.secrets, ...chat.vaultPrompts]) chat.announcedRequests.add(prompt.id)
    chat.update()
  }

  showLaunchRoom(model, context)
}

/**
 * The Launch crew room: Forge leads, and gave your question to itself and Atlas. Scribe joined
 * later, you sent it a picture and a checklist, and Forge's answer came after the talk moved on,
 * so it quotes your question. The room takes your posts and files, and nobody answers.
 */
function showLaunchRoom(model: GatewayModel, context: DemoContext) {
  const room = model.room(roomContactId(launchRoom(context).id))
  if (!room) return
  let seq = 0
  const you = { kind: 'user', id: 'you' }
  const member = (id: string) => ({ kind: 'member', id })
  const event = (kind: string, actor: unknown, text: string, minutesAgo: number, id?: string, extra: Record<string, unknown> = {}) => ({
    room_id: 'launch',
    seq: ++seq,
    event_id: id ?? `demo-${seq}`,
    kind,
    actor,
    authority_epoch: 1,
    payload: { text, thread_id: 'main', ...(kind === 'message.member' ? { member_id: (actor as { id: string }).id } : {}), ...extra },
    created_at: context.ago(minutesAgo) / 1000
  })
  /** A reply to `question`, in its first round unless said. */
  const answering = (question: string, round = 0) => ({ discussion_event_id: question, round_index: round })
  const seat = (profile: string) => ({ member_id: profile, profile, handle: profile, target: { kind: 'local', profile } })
  const events = [
    // Scribe joined once the post was being written; the room says so.
    {
      room_id: 'launch',
      seq: ++seq,
      event_id: 'demo-scribe-joined',
      kind: 'room.members_changed',
      actor: { kind: 'system', id: 'room-control' },
      payload: { previous_members: ['forge', 'atlas'].map(seat), members: ['forge', 'atlas', 'scribe'].map(seat), expected_revision: 1 },
      created_at: context.ago(50) / 1000
    },
    event('message.user', you, 'Launch is Thursday. What’s left?', 42, 'demo-question'),
    {
      room_id: 'launch',
      seq: ++seq,
      event_id: 'demo-assignment',
      kind: 'room.assignment',
      actor: { kind: 'gateway', id: 'demo' },
      payload: { discussion_event_id: 'demo-question', thread_id: 'main', task_id: 'demo-routing', lead_member_id: 'forge', member_ids: ['forge', 'atlas'], fallback: false },
      created_at: context.ago(41) / 1000
    },
    event('message.member', member('forge'), 'Search on Turbopuffer ships behind a flag tomorrow. Staging is waiting on one migration.', 40, undefined, answering('demo-question')),
    event('message.member', member('atlas'), pricingReply, 38, undefined, answering('demo-question')),
    // Sent with a picture and a checklist, which open from the room.
    event('message.user', you, '@scribe how’s the post? Here’s the hero image and the checklist.', 33, 'demo-post', { attachments: demoRoomFiles }),
    event(
      'message.member',
      member('scribe'),
      `The post is ready for a final read. I kept it under 600 words and led with the search demo.\nMEDIA:${demoDocuments.launchPostPath}`,
      31,
      undefined,
      answering('demo-post')
    ),
    event('message.member', member('scribe'), demoMedia.clipReply, 30, undefined, answering('demo-post')),
    // Forge's answer to the first question came after the talk moved on, so it quotes it.
    event('message.member', member('forge'), 'The migration ran on staging, so search is ready for Thursday.', 29, undefined, answering('demo-question'))
  ]
  room.showDemoRoom(events, roomSettings({ purpose: 'Ship the Thursday launch', notes: 'Staging first. Pricing stays as it is.', routing: 'lead', leadId: 'forge' }))
  keepDemoRoomFiles(room)
  nameRoomMembers(model)
}

function showHome(model: GatewayModel, context: DemoContext) {
  const chats = homeChats(context.ago)
  const hermes = model.thread('default')
  showChat(hermes, chats.default)
  hermes.unreadCount = 1
  hermes.runningProcesses = [
    {
      id: 'demo-boiler-watch',
      command: './watch-boiler.sh --until-temp 21',
      startedAt: context.ago(12),
      output: '00:41 living room 19.2°\n00:46 living room 19.8°\n00:51 living room 20.3°'
    }
  ]
  hermes.update()
  // Pantry's chat is reconnecting with a message waiting to send: it comes back a few seconds after
  // you open it or write to it, and what waits goes, in order. (The Mac's demo has this in Tutor's
  // chat, which the web's end-to-end tests send in.)
  const pantry = model.thread('pantry')
  showChat(pantry, chats.pantry)
  pantry.queue = [{ id: 'demo-waiting', text: 'Can you make a shopping list for those three dinners?', isHeld: false, outbox: 'waiting' }]
  pantry.showDemoReconnecting()
}

registerDemo((model, context) => (context.scene === 'home' ? showHome(model, context) : showWork(model, context)))
