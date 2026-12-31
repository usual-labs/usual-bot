/**
 * The demo's half of a chat: scripted replies, the queue, a goal, a widget, a sign-in and older messages. A
 * mixin of `ChatThread`.
 *
 * The demo never connects: a chat answers what you send with a scripted reply, played as the
 * gateway's events would arrive.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { field, uuid } from '@/gateway/json'
import { type Attachment, attachmentKind, type AttachmentRef } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ConnectionTarget } from '@/model/apps/connectionTarget'
import { readPagePrompt } from '@/model/artifacts/pagePrompt'
import { isResolved } from '@/model/chat/connectionRequest'
import { goalStep } from '@/model/chat/gatewayTurn'
import { goalWhileReplying, makeGoal } from '@/model/chat/goal'
import { queuedShown, shownWithFiles } from '@/model/chat/queuedMessage'
import { isVoiceNote } from '@/model/chat/voiceNote'
import type { EarlierPages } from '@/model/chat/threadEarlier'
import type { ThreadState } from '@/model/chat/threadState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { computerDoneText } from '@/model/chat/threadComputer'
import { type BotMachine, guideURL } from '@/model/screen/setUpAsk'

/** A pause in seconds, then an event as the gateway would send it. */
export type DemoStep = [pause: number, type: string, payload: Record<string, unknown>]

function todos(read: string, check: string) {
  return {
    todos: [
      { id: 'read', content: 'Read the notes', status: read },
      { id: 'check', content: 'Run the checks', status: check }
    ],
    revision: 1
  }
}

const helper = { subagent_id: 'demo-helper', goal: 'Look through the logs' }

/** A turn from a pretend gateway: thinking, three tool calls (one fails, as a command that exits non-zero does), then a reply as it streams. */
const replyScript: DemoStep[] = [
  [0.3, 'thinking.delta', { text: '(¬‿¬) pondering...' }],
  [0.5, 'todo.updated', todos('in_progress', 'pending')],
  [1.0, 'tool.start', { tool_id: 'demo-1', name: 'read_file', context: 'notes.md' }],
  [1.2, 'tool.complete', { tool_id: 'demo-1' }],
  [0.1, 'tool.start', { tool_id: 'demo-0', name: 'terminal', context: 'npm test', args: { command: 'npm test' } }],
  [
    0.9,
    'tool.complete',
    { tool_id: 'demo-0', duration_s: 0.9, result: { output: '  search\n    ✓ falls back when Turbopuffer errors\n    1) answers within 300 ms\n\n  1 failing', exit_code: 1 } }
  ],
  [0.1, 'thinking.delta', { text: '(◔_◔) mulling...' }],
  [0.1, 'todo.updated', todos('completed', 'in_progress')],
  [0.1, 'subagent.start', helper],
  [0.1, 'tool.start', { tool_id: 'demo-2', name: 'terminal', context: 'npm test', args: { command: 'npm test -- --timeout 500' } }],
  [0.5, 'subagent.tool', { subagent_id: 'demo-helper', tool_name: 'read_file', tool_preview: 'app.log' }],
  [0.6, 'tool.progress', { tool_id: 'demo-2', percent: 60 }],
  [0.8, 'subagent.complete', { subagent_id: 'demo-helper', status: 'completed' }],
  [
    0.4,
    'tool.complete',
    { tool_id: 'demo-2', duration_s: 1.8, result: { output: '  search\n    ✓ falls back when Turbopuffer errors\n    ✓ answers within 300 ms\n\n  2 passing', exit_code: 0 } }
  ],
  [0.1, 'todo.updated', todos('completed', 'completed')],
  [1.4, 'thinking.delta', { text: '٩(๑❛ᴗ❛๑)۶ formulating...' }],
  ...[
    'I read the notes and ran the checks. ',
    'Everything you asked about still holds, ',
    'and nothing else needs your attention.\n\n',
    '- The tests pass on a second run.\n',
    '- The logs are quiet.'
  ].map((text, index): DemoStep => [index === 0 ? 1.2 : 0.35, 'message.delta', { text }]),
  [0.3, 'message.complete', {}]
]

/** The Bot rewrites the widget's page, with no words in the chat. */
const widgetScript: DemoStep[] = [
  [0.4, 'tool.start', { tool_id: 'widget-1', name: 'terminal', context: 'find /var/log -mtime +14' }],
  [1.0, 'tool.complete', { tool_id: 'widget-1' }],
  [0.2, 'tool.start', { tool_id: 'widget-2', name: 'write_file', context: 'work/disk.html' }],
  [0.6, 'tool.complete', { tool_id: 'widget-2' }],
  [0.2, 'message.complete', { status: 'complete' }]
]

/** What a Bot says once it has read its guide (`docs/bots`), up to its question. */
const setUpWords: Record<BotMachine, string[]> = {
  computer: [
    'It’s a desktop of my own, with a screen, a mouse and a browser. It isn’t your screen, and I can’t see yours.\n\n',
    '**What I could do with it**\n\n- Fill in the forms on sites that have no other way in\n- Use a program that only has windows and buttons\n- Get as far as a sign-in, then let you do that step\n\n',
    'You can watch me live, take over, and hand it back.\n\n',
    '**Before you say yes:** I’d install about 1 GB on your gateway, and your other Bots there could reach this screen too.\n\n',
    'Shall I set it up?'
  ],
  browser: [
    'I’d browse with a copy of your own browser, signed in where you are. Your windows stay as they are.\n\n',
    '**What I could do with it**\n\n- Look up an order or an invoice behind a sign-in\n- Fill in a form and stop before the last step\n- Read a site you use every day and tell you what’s new\n\n',
    'You can watch every page I open.\n\n',
    '**Before you say yes:** I’d have your sign-ins, and what I do on those sites is done in your name.\n\n',
    'Shall I set it up?'
  ]
}

const setUpScript = (machine: BotMachine): DemoStep[] => [
  [0.3, 'thinking.delta', { text: '(¬‿¬) reading...' }],
  [0.5, 'tool.start', { tool_id: 'demo-guide', name: 'web_extract', context: guideURL(machine) }],
  [1.0, 'tool.complete', { tool_id: 'demo-guide' }],
  ...setUpWords[machine].map((text): DemoStep => [0.4, 'message.delta', { text }]),
  [0.3, 'message.complete', {}]
]

/** After you did the step on its computer: it carries on there, long enough to see its screen in the chat. */
const carryOnScript: DemoStep[] = [
  [0.6, 'tool.start', { tool_id: 'demo-look', name: 'computer_use', context: 'take a screenshot' }],
  [2.5, 'tool.complete', { tool_id: 'demo-look' }],
  [0.3, 'tool.start', { tool_id: 'demo-order', name: 'computer_use', context: 'click “Place order”' }],
  [4.0, 'tool.complete', { tool_id: 'demo-order' }],
  [1.0, 'message.delta', { text: 'You’re signed in, and the order is placed. It comes on Saturday between 9:00 and 10:00.' }],
  [0.3, 'message.complete', {}]
]

export class ThreadDemo {
  /** The demo: a chat already open and showing `state`, which answers what you send with a scripted reply. */
  showDemoChat(this: ChatThread, state: ThreadState) {
    this.state = state
    this.sessionId = 'sample'
    this.hasFullHistory = true
    this.restartEarlier([], this.demoEarlier !== null)
    this.phase = 'ready'
    this.playsDemoReplies = true
    this.demoFlags = null
    this.update()
  }

  demoEvent(this: ChatThread, type: string, payload: Record<string, unknown>): GatewayEvent {
    return { type, session_id: 'sample', payload } as GatewayEvent
  }

  /** Plays `script` as the gateway would send it, a pause before each event. */
  playDemoScript(this: ChatThread, script: DemoStep[], before?: (type: string, payload: Record<string, unknown>) => void) {
    let delay = 0
    for (const [pause, type, payload] of script) {
      delay += pause * 1000
      const timer = setTimeout(() => {
        this.demoTimers.delete(timer)
        before?.(type, payload)
        this.apply(this.demoEvent(type, payload))
      }, delay)
      this.demoTimers.add(timer)
    }
  }

  cancelDemoTimers(this: ChatThread) {
    for (const timer of this.demoTimers) clearTimeout(timer)
    this.demoTimers.clear()
  }

  playDemoReply(this: ChatThread) {
    const asked = this.state.items.findLast((item) => item.content.kind === 'user')?.content
    const machine = asked?.kind === 'user' ? (['computer', 'browser'] as const).find((one) => asked.text.includes(guideURL(one))) : undefined
    if (asked?.kind === 'user' && asked.text === computerDoneText) return this.playDemoScript(carryOnScript)
    if (asked?.kind === 'user' && this.demoAnswers?.(asked.text)) return
    this.playDemoScript(machine ? setUpScript(machine) : replyScript)
  }

  /** The demo: the Bot rewrites the widget's page, with no words in the chat. What an artifact's page sent is a line there, and gets an answer. */
  playDemoWidgetTurn(this: ChatThread, prompt: string) {
    const page = readPagePrompt(prompt)
    this.widgetTurnRunning = true
    if (page) {
      this.state.promptLocally({ kind: 'pagePrompt', ...page })
      this.update()
      if (!this.demoAnswers?.(page.text)) this.playDemoScript(replyScript)
      return
    }
    this.state.beginTurn()
    this.update()
    this.playDemoScript(widgetScript, (type) => {
      if (type === 'message.complete') this.demoWidgetAnswered?.(prompt)
    })
  }

  /** The demo has no gateway to send the next queued message when a reply ends. */
  startNextDemoQueued(this: ChatThread) {
    if (!this.isDemo || this.state.isRunning) return
    const item = this.queue.find((queued) => !queued.isHeld && queued.outbox === undefined)
    if (!item) return
    this.queue = this.queue.filter((queued) => queued !== item)
    if (item.isFromWidget) return this.playDemoWidgetTurn(item.text)
    this.state.sendLocally(queuedShown(item))
    this.update()
    this.playDemoReply()
  }

  /** The demo: a message with files shows as sent, as there's no gateway to upload them to. */
  sendDemo(this: ChatThread, text: string, attachments: Attachment[]) {
    const refs = this.demoRefs(attachments)
    this.state.sendLocally(shownWithFiles(text, refs))
    this.update()
    this.playDemoReply()
  }

  /**
   * Where the demo says files went, kept so the page can show them back. A voice note gets a folder
   * of its own, as each one sent is a new file the player mustn't mix up with the last, and plays
   * from this app's copy.
   */
  demoRefs(this: ChatThread, attachments: Attachment[]): AttachmentRef[] {
    return attachments.map((attachment) => {
      const folder = isVoiceNote(attachment.name) ? `demo-${uuid().slice(0, 8)}/` : ''
      const ref: AttachmentRef = { kind: attachmentKind(attachment), path: '/home/hermes/shared/' + folder + attachment.name }
      if (ref.kind === 'image' || folder) this.sentImages.set(ref.path, attachment.data)
      return ref
    })
  }

  /** `/goal <words>` and its `pause`, `resume` and `clear` in the demo. `false` for anything else. */
  runDemoGoalCommand(this: ChatThread, text: string): boolean {
    if (!this.isDemo || !text.toLowerCase().startsWith('/goal')) return false
    const argument = text.slice('/goal'.length).trim()
    switch (argument.toLowerCase()) {
      case 'pause':
        this.stopGoal()
        break
      case 'resume':
      case 'continue':
        this.continueGoal()
        break
      case 'clear':
      case 'stop':
      case 'done':
        this.goal = null
        this.update()
        break
      case '':
      case 'status':
      case 'show':
        break
      default:
        if (this.state.isRunning) {
          this.notice(goalWhileReplying)
          return true
        }
        this.goal = makeGoal(argument)
        this.state.sendLocally(text)
        this.update()
        this.playDemoReply()
    }
    return true
  }

  /** A demo reply ended: the goal's turn is counted, and it goes on until its third. */
  continueDemoGoal(this: ChatThread, payload: unknown) {
    const goal = this.goal
    if (!this.isDemo || this.state.isRunning || goal?.status !== 'active' || field(payload, 'status') !== undefined) return
    const turnsUsed = goal.turnsUsed + 1
    const done = turnsUsed >= 3
    this.goal = { ...goal, turnsUsed, status: done ? 'done' : 'active', lastCheck: done ? 'The reply shows the work finished and checked.' : 'One more step is left.' }
    if (!done) {
      this.state.addNotice(goalStep)
      this.state.beginTurn()
    }
    this.update()
    if (!done) this.playDemoReply()
  }

  /** The demo: a sign-in "finishes" a moment later, as there's no gateway to report it. */
  demoConnect(this: ChatThread, name: string) {
    const timer = setTimeout(() => {
      this.demoTimers.delete(timer)
      this.demoSettle((target) => (target.name === name ? { ...target, state: 'connected' } : target))
    }, 2000)
    this.demoTimers.add(timer)
  }

  demoSettle(this: ChatThread, change: (target: ConnectionTarget) => ConnectionTarget) {
    const card = this.connection
    if (!card) return
    const targets = card.request.targets.map(change)
    const request = { ...card.request, targets, seq: card.request.seq + 1, ending: targets.every(isResolved) ? ('all_resolved' as const) : card.request.ending }
    this.connection = { ...card, request }
    if (request.ending !== null) this.endConnection()
    this.update()
  }

  /** The demo's stand-in for a page of older messages. */
  async readDemoEarlier(this: ChatThread, pages: EarlierPages): Promise<readonly TranscriptItem[]> {
    const history = this.demoEarlier ?? []
    // It takes a moment, so "Loading" and search's "Finding the message" show.
    await new Promise((resolve) => setTimeout(resolve, 700))
    if (this.earlierPages !== pages) return []
    this.demoEarlier = null
    this.hasEarlier = false
    return this.state.addEarlier(history)
  }
}
