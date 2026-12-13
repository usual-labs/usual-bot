/**
 * Port of HermesKit/Stores/AppModel+AskHermes.swift's request: setup the app has no screen for,
 * written as a message to the main Bot, which you see before it goes (the Ask Hermes sheet). Any
 * screen asks with `askHermes(…)`; the sheet, mounted once in the app, follows `askHermesRequests`.
 * Keys never go in the chat: a message ends with `AskHermes.care(secretTool:)`'s words, which the
 * sheet adds.
 */
import { Observable } from '@/model/observable'

export interface AskHermesRequest {
  /** The message to start from. None opens on the list of prepared messages. */
  message?: string
  /** What to run on the gateway's computer instead, for when the main Bot can't. */
  command?: string
}

class AskHermesRequests extends Observable {
  /** The request the sheet shows, or none while it's closed. */
  shown: AskHermesRequest | null = null

  open(request: AskHermesRequest) {
    this.shown = request
    this.changed()
  }

  close() {
    if (this.shown === null) return
    this.shown = null
    this.changed()
  }
}

export const askHermesRequests = new AskHermesRequests()

export function askHermes(request: AskHermesRequest = {}) {
  askHermesRequests.open(request)
}
