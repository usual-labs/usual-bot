/**
 * Port of HermesKit/Stores/AppModel+AskHermes.swift's request: setup the app has no screen for,
 * written as a message to the main Bot, which you see before it goes (the Ask Hermes sheet). Any
 * screen asks with `askHermes(…)`; the sheet, mounted once in the app, follows `askHermesRequests`.
 * Keys never go in the chat: a message ends with `AskHermes.care(secretTool:)`'s words, which the
 * sheet adds (`askHermesMessage`).
 */
import { Observable } from '@/model/observable'

export interface AskHermesRequest {
  /** The message to start from. None opens on the list of prepared messages. */
  message?: string
  /** `message` as it is, with no line about plans and keys added. */
  isPrepared?: boolean
  /** What to run on the gateway's computer instead, for when the main Bot can't. */
  command?: string
}

class AskHermesRequests extends Observable {
  /** The request the sheet shows, or none while it's closed. */
  shown: AskHermesRequest | null = null
  /** Goes up with each request shown, so the sheet starts afresh for the next one. */
  serial = 0
  /** Asked while one was up: each shows once the one before it closes, as on the Mac. */
  private waiting: AskHermesRequest[] = []

  open(request: AskHermesRequest) {
    if (this.shown !== null) {
      this.waiting.push(request)
      return
    }
    this.shown = request
    this.serial += 1
    this.changed()
  }

  close() {
    if (this.shown === null) return
    this.shown = this.waiting.shift() ?? null
    if (this.shown) this.serial += 1
    this.changed()
  }
}

export const askHermesRequests = new AskHermesRequests()

export function askHermes(request: AskHermesRequest = {}) {
  askHermesRequests.open(request)
}

/**
 * Every message ends with this: the plan first, nothing changed unasked, keys never in the chat.
 * With the plugin, `request_secret` asks for a key in a private card (decisions.md › The gateway plugin).
 */
export function askHermesCare(secretTool: boolean): string {
  return secretTool
    ? 'Explain your plan first, and ask before you change anything. If you need a key or password, ask me with the request_secret tool, never in the chat.'
    : 'Explain your plan first, and ask before you change anything. Don’t ask me to paste a key or password in the chat: tell me where to put it instead.'
}

/** `request` with `askHermesCare` after it. */
export function askHermesMessage(request: string, secretTool: boolean): string {
  const trimmed = request.trim()
  return trimmed ? `${trimmed}\n\n${askHermesCare(secretTool)}` : askHermesCare(secretTool)
}

export type AskHermesTopicId = 'email' | 'skill' | 'voice' | 'backup' | 'messaging' | 'trouble'

/** Setup the app has no screen for, as a prepared message: `AskHermesTopic`. */
export interface AskHermesTopic {
  id: AskHermesTopicId
  title: string
  /** What to ask for, before `askHermesCare`. */
  request: string
  /** The `hermes` command that does it on the gateway's computer (`website/docs/reference/cli-commands.md`). */
  command: string
}

export const askHermesTopics: AskHermesTopic[] = [
  { id: 'email', title: 'Connect email or a calendar', request: 'Connect my email and calendar so you can read and manage them for me.', command: 'hermes connectors list' },
  { id: 'skill', title: 'Add a skill', request: 'Help me add a skill. Ask what I want it for and suggest a few.', command: 'hermes skills browse' },
  { id: 'voice', title: 'Set up voice replies', request: 'Set up voice replies, so you can answer me out loud.', command: 'hermes setup tts' },
  {
    id: 'backup',
    title: 'Back up Hermes',
    request: 'Back up Hermes: settings, Bots, skills and chats. Tell me where the backup goes and how to restore it.',
    command: 'hermes backup'
  },
  {
    id: 'messaging',
    title: 'Connect Discord, Slack or Signal',
    request: 'Connect Discord, Slack or Signal so I can message my Bots there. Ask me which one first.',
    command: 'hermes gateway setup'
  },
  { id: 'trouble', title: 'Something isn’t working', request: 'Something isn’t working in Hermes. Find out what’s wrong and tell me how you’d fix it.', command: 'hermes doctor' }
]
