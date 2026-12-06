/**
 * Port of HermesKit/Chat/LiveActivity.swift.
 *
 * What a chat's Bot is doing between its messages. None of it is cached: a chat reopened mid-turn
 * gets the to-do list back from Hermes. A finished turn keeps its list and helpers as a transcript
 * item (`progress`).
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { field, int, nonBlank, rows, str } from '@/gateway/json'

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

export type HelperStatus = 'running' | 'done' | 'failed'

/** A subagent the turn handed part of the work to. */
export interface Helper {
  id: string
  goal: string
  status: HelperStatus
  /** The tool it used last, and on what. */
  tool?: string
  detail?: string
}

/** Hermes's "{face} {verb}..." line, from its own CLI. A Hermes skin can change both lists. */
export interface Mood {
  /** Kaomoji such as "( •_•)>⌐■-■": shown, but not read aloud. */
  face: string | null
  verb: string
}

/** Takes only that shape, so another message on this event isn't shown as a mood. */
export function parseMood(text: string): Mood | null {
  let value = text.trim()
  if (!value.endsWith('...') && !value.endsWith('…')) return null
  value = value.replace(/[.…]+$/u, '')
  // The verb is the last words made of letters alone; faces always hold a symbol.
  const words = value.split(' ').filter((word) => word !== '')
  const verb: string[] = []
  while (words.length > 0 && /^\p{L}+$/u.test(words[words.length - 1])) verb.unshift(words.pop()!)
  if (verb.length === 0) return null
  return { verb: verb.join(' '), face: words.length === 0 ? null : words.join(' ') }
}

/** Hermes's explained waits and reconnects, without their leading symbol. */
export function waitText(text: string): string | null {
  const value = text.trim()
  const wait = /^[⏳⚠↻⚙]\S*\s*((still\s+)?waiting on|loading|processing prompt|no (output|response)|model returned|rate limited|provider (overloaded|temporarily unavailable))/iu
  if (!wait.test(value)) return null
  return value.replace(/^\P{L}+/u, '')
}

/** Whether a status line says the chat left its model for a fallback. */
export function isFallback(payload: unknown): boolean {
  if (str(field(payload, 'kind')) === 'fallback') return true
  return /model fallback|provider fallback|switched to fallback|switching to fallback/i.test(str(field(payload, 'text')) ?? '')
}

export class LiveActivity {
  todos: Todo[] = []
  helpers: Helper[] = []
  /** The face and verb Hermes picks at random for each model call, such as "(¬‿¬) pondering". */
  mood: Mood | null = null
  /** A provider wait in Hermes's words. */
  private wait: string | null = null
  private compressing = false
  private reasoning = ''
  /** Newest to-do snapshot seen; it outlives the turn, as an older one could still arrive. */
  private todoRevision = 0

  /** What the turn is waiting on, when that's something other than the model thinking. */
  get status(): string | null {
    return this.compressing ? 'Compressing the conversation…' : this.wait
  }

  /** The latest line of the Bot's reasoning, when Hermes is set to share it. */
  get thought(): string | null {
    const lines = this.reasoning.split(/\r?\n/).filter((line) => line !== '')
    return nonBlank(lines[lines.length - 1]) ?? null
  }

  /** The list once it's worth showing: cancelled items count for nothing. */
  get countedTodos(): Todo[] {
    return this.todos.filter((todo) => todo.status !== 'cancelled')
  }

  /** A key that changes whenever anything shown changes, for telling the views. */
  get signature(): string {
    return JSON.stringify([this.todos, this.helpers, this.mood, this.wait, this.compressing, this.thought])
  }

  apply(event: GatewayEvent) {
    const payload: unknown = event.payload
    switch (event.type as string) {
      case 'status.update':
        switch (str(field(payload, 'kind'))) {
          case 'compacting':
          case 'compressing':
            this.compressing = true
            break
          case 'compacted':
          case 'ready':
            this.compressing = false
            break
        }
        break
      case 'thinking.delta': {
        // One per model call: a face and verb, or an explained wait. An empty one ends both.
        const text = str(field(payload, 'text')) ?? ''
        this.wait = waitText(text)
        if (this.wait === null) this.mood = parseMood(text)
        break
      }
      case 'reasoning.delta':
        this.reasoning = (this.reasoning + (str(field(payload, 'text')) ?? '')).slice(-600)
        break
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
    }
  }

  /** The turn moved on to its reply or a tool: whatever it was waiting on is over. */
  moveOn() {
    this.wait = null
    this.mood = null
    this.reasoning = ''
  }

  /** A helper Hermes sent to the background outlasts a turn that finished; one stopped or failed takes its helpers with it. */
  endTurn(finished = false) {
    const helpers = finished ? this.helpers.filter((helper) => helper.status === 'running') : []
    this.todos = []
    this.helpers = helpers
    this.mood = null
    this.wait = null
    this.compressing = false
    this.reasoning = ''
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

  private updateHelper(type: string, payload: unknown) {
    // Hermes may leave the ID out; then a helper is its place in the batch, as in its own app.
    const goal = nonBlank(str(field(payload, 'goal')))
    const place = `${str(field(payload, 'parent_id')) ?? 'root'}:${int(field(payload, 'task_index')) ?? 0}`
    const id = nonBlank(str(field(payload, 'subagent_id'))) ?? `${place}:${goal ?? ''}`
    const helper: Helper = { ...(this.helpers.find((item) => item.id === id) ?? { id, goal: goal ?? 'Helper', status: 'running' }) }
    if (goal !== undefined) helper.goal = goal
    const tool = nonBlank(str(field(payload, 'tool_name')))
    if (tool !== undefined) {
      helper.tool = tool
      helper.detail = nonBlank(str(field(payload, 'tool_preview')))
    }
    if (type === 'subagent.complete') {
      const status = str(field(payload, 'status'))
      helper.status = status === undefined || status === 'completed' ? 'done' : 'failed'
      helper.tool = undefined
      helper.detail = undefined
    }
    const index = this.helpers.findIndex((item) => item.id === id)
    this.helpers = index >= 0 ? this.helpers.map((item, at) => (at === index ? helper : item)) : [...this.helpers, helper]
  }
}
