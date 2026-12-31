/**
 * What a chat's Bot is doing between its messages. None of it is cached: a chat reopened mid-turn
 * gets the to-do list back from Hermes. A finished turn keeps its list and helpers as a transcript
 * item (`progress`).
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { bool, field, int, nonBlank, num, rows, str } from '@/gateway/json'
import { MadeArtifacts } from '@/model/chat/madeArtifacts'

export type TodoStatus = 'pending' | 'active' | 'done' | 'cancelled'

/** One line of the Bot's to-do list. */
export interface Todo {
  id: string
  text: string
  status: TodoStatus
}

export function parseTodo(row: unknown): Todo | null {
  const text = nonBlank(str(field(row, 'content')))
  if (text === undefined) return null
  const statuses: Record<string, TodoStatus> = { completed: 'done', in_progress: 'active', cancelled: 'cancelled' }
  return { id: str(field(row, 'id')) ?? text, text, status: statuses[str(field(row, 'status')) ?? ''] ?? 'pending' }
}

export type HelperStatus = 'running' | 'done' | 'failed' | 'stopped'

/**
 * A subagent the turn handed part of the work to. A finished turn keeps its finished helpers in the
 * transcript, so every field added later is optional: older copies lack it.
 */
export interface Helper {
  id: string
  goal: string
  status: HelperStatus
  /** The tool it used last, and on what. */
  tool?: string
  detail?: string
  /** Hermes's ID for it, which Stop, Steer and its output need. Older gateways leave it out. */
  subagentId?: string
  /** When it started (ms), as Hermes said (`subagent.list`) or when this page heard. */
  startedAt?: number
  /** How long it ran, once it's finished. */
  seconds?: number
  /** The model it runs on, when Hermes says. */
  model?: string
  /** The last thing you told it, while it runs. */
  steer?: string
  /** `false` when Hermes says it can't take a message now (`accepting_steer`). */
  acceptsSteer?: boolean
}

/** It's over: it isn't doing anything now, and its time is up. */
export function endedHelper(helper: Helper, status: HelperStatus, date: number, seconds?: number): Helper {
  const ran = seconds ?? helper.seconds ?? (helper.startedAt === undefined ? undefined : (date - helper.startedAt) / 1000)
  return { ...helper, status, seconds: ran, tool: undefined, detail: undefined, steer: undefined }
}

/** Hermes's terminal statuses: `completed`, `interrupted`, and the rest are failures. */
function helperOutcome(status: string | undefined): HelperStatus {
  if (status === undefined || status === 'completed') return 'done'
  return status === 'interrupted' ? 'stopped' : 'failed'
}

/** Whether a status line says the chat left its model for a fallback. */
export function isFallback(payload: unknown): boolean {
  if (str(field(payload, 'kind')) === 'fallback') return true
  return /model fallback|provider fallback|switched to fallback|switching to fallback/i.test(str(field(payload, 'text')) ?? '')
}

export class LiveActivity {
  todos: Todo[] = []
  helpers: Helper[] = []
  /** The pages it made or changed this turn. */
  readonly artifacts = new MadeArtifacts()
  /** Newest to-do snapshot seen; it outlives the turn, as an older one could still arrive. */
  private todoRevision = 0

  /** The list once it's worth showing: cancelled items count for nothing. */
  get countedTodos(): Todo[] {
    return this.todos.filter((todo) => todo.status !== 'cancelled')
  }

  apply(event: GatewayEvent) {
    const payload: unknown = event.payload
    switch (event.type as string) {
      case 'todo.updated':
        this.restoreTodos(payload)
        break
      case 'subagent.spawn_requested':
      case 'subagent.start':
      case 'subagent.thinking':
      case 'subagent.tool':
      case 'subagent.progress':
      case 'subagent.complete':
        this.updateHelper(event.type, payload)
        break
      default:
        this.artifacts.apply(event)
    }
  }

  /** A helper Hermes sent to the background outlasts a turn that finished; one stopped or failed takes its helpers with it. */
  endTurn(finished = false) {
    const helpers = finished ? this.helpers.filter((helper) => helper.status === 'running') : []
    this.todos = []
    this.helpers = helpers
    this.artifacts.endTurn()
  }

  dropFinishedHelpers() {
    this.helpers = this.helpers.filter((helper) => helper.status === 'running')
  }

  /** Takes a full to-do snapshot (`{todos, revision}`), unless a newer one was already seen. */
  restoreTodos(snapshot: unknown) {
    const list = field(snapshot, 'todos')
    if (!Array.isArray(list)) return
    const revision = int(field(snapshot, 'revision')) ?? this.todoRevision
    if (revision < this.todoRevision) return
    this.todoRevision = revision
    this.todos = rows(list).map(parseTodo).filter((todo): todo is Todo => todo !== null)
  }

  private updateHelper(type: string, payload: unknown, date = Date.now()) {
    // Hermes may leave the ID out; then a helper is its place in the batch, as in its own app.
    const goal = nonBlank(str(field(payload, 'goal')))
    const place = `${str(field(payload, 'parent_id')) ?? 'root'}:${int(field(payload, 'task_index')) ?? 0}`
    const subagentId = nonBlank(str(field(payload, 'subagent_id')))
    const id = subagentId ?? `${place}:${goal ?? ''}`
    let helper: Helper = { ...(this.helpers.find((item) => item.id === id) ?? { id, goal: goal ?? 'Helper', status: 'running' }) }
    if (goal !== undefined) helper.goal = goal
    if (subagentId !== undefined) helper.subagentId = subagentId
    const model = nonBlank(str(field(payload, 'model')))
    if (model !== undefined) helper.model = model
    // Its clock starts when it does; one waiting for a free slot hasn't started.
    if (type === 'subagent.start' || helper.startedAt === undefined) helper.startedAt = date
    const tool = nonBlank(str(field(payload, 'tool_name')))
    if (tool !== undefined) {
      helper.tool = tool
      helper.detail = nonBlank(str(field(payload, 'tool_preview')))
    }
    if (type === 'subagent.complete') helper = endedHelper(helper, helperOutcome(str(field(payload, 'status'))), date, num(field(payload, 'duration_seconds')))
    this.upsertHelper(helper)
  }

  /**
   * Takes `subagent.list`'s live children, so a chat that attaches while helpers run shows them. One
   * thought running that the list leaves out ended unseen, and goes; one first heard of after the
   * list was asked for (`asked`, ms) may be too new for it.
   */
  adoptHelpers(list: unknown, asked: number) {
    if (!Array.isArray(list)) return
    const listed = new Set<string>()
    for (const row of list) {
      const subagentId = nonBlank(str(field(row, 'subagent_id')))
      const status = str(field(row, 'status'))
      if (subagentId === undefined || !(status === undefined || status === 'running' || status === 'queued')) continue
      listed.add(subagentId)
      const goal = nonBlank(str(field(row, 'goal')))
      const helper: Helper = { ...(this.helpers.find((item) => item.subagentId === subagentId || item.id === subagentId) ?? { id: subagentId, goal: goal ?? 'Helper', status: 'running' }) }
      helper.subagentId = subagentId
      helper.status = 'running'
      if (goal !== undefined) helper.goal = goal
      const model = nonBlank(str(field(row, 'model')))
      if (model !== undefined) helper.model = model
      const started = num(field(row, 'started_at'))
      if (started !== undefined && status !== 'queued') helper.startedAt = started * 1000
      const tool = nonBlank(str(field(row, 'last_tool')))
      if (helper.tool === undefined && tool !== undefined) helper.tool = tool
      const accepts = bool(field(row, 'accepting_steer'))
      if (accepts !== undefined) helper.acceptsSteer = accepts
      this.upsertHelper(helper)
    }
    this.helpers = this.helpers.filter((helper) => helper.status !== 'running' || helper.subagentId === undefined || listed.has(helper.subagentId) || (helper.startedAt ?? 0) >= asked)
  }

  /** Changes one helper, by ID; nothing when it's gone. */
  changeHelper(id: string, change: (helper: Helper) => Helper) {
    this.helpers = this.helpers.map((helper) => (helper.id === id ? change(helper) : helper))
  }

  /** The reply was stopped, on a gateway that can't list helpers: they're taken as stopped. */
  stopRunningHelpers(date = Date.now()) {
    this.helpers = this.helpers.map((helper) => (helper.status === 'running' ? endedHelper(helper, 'stopped', date) : helper))
  }

  private upsertHelper(helper: Helper) {
    const index = this.helpers.findIndex((item) => item.id === helper.id)
    this.helpers = index >= 0 ? this.helpers.map((item, at) => (at === index ? helper : item)) : [...this.helpers, helper]
  }
}
