/**
 * Answers Shortcuts and Siri (App/Shortcuts/ShortcutIntents.swift) in the main window: the extension
 * asks first ("Send … to Forge?"), and this does it and says how it went. `model/shortcuts` has the
 * rules; what needs the page is here, opening a chat and starting a call.
 */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { contactPath } from '@/features/shell/routes'
import { currentCall } from '@/features/voice/currentCall'
import { appLock } from '@/lib/appLock'
import type { AppModel } from '@/model/AppModel'
import { askFromShortcut, routinesForShortcut, runRoutineFromShortcut, sendFromShortcut, type ShortcutDelivery, ShortcutProblem, shortcutGateway, shortcutWords } from '@/model/shortcuts/shortcuts'
import { used } from '@/model/watch/used'
import { stopwatch, watch } from '@/model/watch/watch'
import type { DesktopAnswer, DesktopAsk } from '@shared/desktopTrials'

/** An answer has to be back in the extension's hands before it stops waiting. */
const spareMs = 1_000
/** How long a voice chat waits for a running reply, or for the app to be unlocked (`ChatThread.callAskLimit`). */
const callWaitMs = 120_000

export function deliveryWords(name: string, delivery: ShortcutDelivery): string {
  switch (delivery) {
    case 'sent':
      return `Sent to ${name}.`
    case 'queued':
      return `${name} is replying. Your message is next in the queue.`
    case 'behindUnsent':
      return shortcutWords.behindUnsent
  }
}

export interface AskParts {
  app: AppModel
  /** Shows the main window at an address of the page's. */
  open: (path: string) => void
}

export async function answerAsk(ask: DesktopAsk, parts: AskParts): Promise<DesktopAnswer> {
  const ms = stopwatch()
  try {
    const answer = await answered(ask, parts)
    used('shortcut')
    watch('shortcut.done', { what: ask.do, ms: ms() })
    return answer
  } catch (error) {
    const known = error instanceof ShortcutProblem
    watch('shortcut.refused', { what: ask.do, ms: ms(), known })
    return { problem: known ? error.message : 'Usual Bot couldn’t finish that. Try again.' }
  }
}

async function answered(ask: DesktopAsk, { app, open }: AskParts): Promise<DesktopAnswer> {
  const { chat, text, gateway } = ask
  const left = ask.until - Date.now() - spareMs
  switch (ask.do) {
    case 'message': {
      const { name, delivery } = await sendFromShortcut(app, ask, left)
      return { words: deliveryWords(name, delivery) }
    }
    case 'ask':
      // Shortcuts would show the answer without asking who's there. Sending shows nothing.
      if (appLock.isLocked) throw new ShortcutProblem(shortcutWords.locked)
      return { words: await askFromShortcut(app, { text, chat, gateway, advanced: chatPreferences.advancedView }, left) }
    case 'routines':
      return { routines: await routinesForShortcut(app, left) }
    case 'runRoutine':
      return { words: `Started “${await runRoutineFromShortcut(app, ask, left)}”. Its result goes where the routine sends it.` }
    case 'open':
    case 'call': {
      const on = shortcutGateway(app, gateway)
      const contact = on.contact(on.currentId(chat))
      if (!contact) throw new ShortcutProblem(shortcutWords.noSuchChat)
      if (ask.do === 'call' && contact.kind !== 'agent') throw new ShortcutProblem(shortcutWords.notABot(contact.name))
      open(contactPath(on.id, contact.id))
      if (ask.do === 'call') void callWhenReady(app, on.id, contact.id)
      return { words: '' }
    }
  }
}

/** Starts the call when the call button would show, once any reply has finished. Not after you've gone to another chat. */
export async function callWhenReady(app: AppModel, gatewayId: string, contactId: string, waitMs = callWaitMs) {
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    const gateway = app.active
    if (gateway?.id !== gatewayId) return
    const thread = gateway.existingThread(contactId)
    if (!appLock.isLocked && gateway.visibleContactId === contactId && thread?.canSend && !thread.state.isRunning) return currentCall.start(gateway, contactId)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}
