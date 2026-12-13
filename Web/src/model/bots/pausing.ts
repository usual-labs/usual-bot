/**
 * Port of HermesKit/Stores/AppModel+Pause.swift and ChatThread+Pause.swift: pausing a Bot, or every Bot.
 *
 * Hermes's own `/pause` holds the whole gateway, your messages from here included, and has no
 * Webapp call, so a pause here is built from parts: the Bot's routines are turned off
 * (`/api/cron/jobs/{id}/pause`), and what it's doing is stopped (its reply, goal, helpers and
 * background commands). `BotPauses` remembers which routines were on, and Resume turns back on
 * those and no others. Messages still reach a paused Bot, here and from messaging apps, and it
 * answers them: a pause holds what it does on its own.
 *
 * Not on the web yet: stopping a routine's run already under way. The Mac stops it with the
 * routine's Stop, which the web's routines don't have; the run ends by itself, and no other starts.
 */
import { describeError } from '@/gateway/errors'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import { PauseCopies, type PauseCopy, pauseFromCopy, union } from '@/model/bots/pauseCopy'
import { type BotPauses, followRosterPauses, pausesOf } from '@/model/bots/pauses'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { RoutineList } from '@/model/routines/RoutineList'

/** How often a pause left half-done is tried again, at most: a refusal isn't asked again every read. */
export const pauseSettleMs = 5 * 60_000

/** Every Bot, hidden ones too: a hidden Bot's routines still run. */
export function pausableBots(model: GatewayModel): Contact[] {
  const seen = new Set<string>()
  return [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent' && (seen.has(contact.id) ? false : (seen.add(contact.id), true)))
}

export function pausedBotCount(model: GatewayModel): number {
  const pauses = pausesOf(model)
  return pausableBots(model).filter((bot) => pauses.isPaused(bot.id)).length
}

/** Every Bot is paused, so Pause Every Bot becomes Resume All. */
export function everyBotPaused(model: GatewayModel): boolean {
  const pauses = pausesOf(model)
  const bots = pausableBots(model)
  return bots.length > 0 && bots.every((bot) => pauses.isPaused(bot.id))
}

/** Why nothing can be paused or resumed now; `null` when it can. */
export function pausingUnavailable(model: GatewayModel): string | null {
  if (model.isDemo || model.onlineLink) return null
  return 'Connect to your gateway to pause or resume.'
}

function routinesOf(model: GatewayModel, contact: Contact): RoutineList {
  return profileFeatures(model).routines(contact)
}

/** Whether the page is still on the link a pause or resume began on: a sign-in that ended stops it. */
function stillOn(model: GatewayModel, connection: number): boolean {
  return model.isDemo || (model.connection === connection && model.onlineLink !== null)
}

/**
 * Pauses `contact`: its routines are turned off, after saving which were on, and what it's doing is
 * stopped. A routine that won't turn off is said under the Bot and tried again later.
 */
export async function pauseBot(model: GatewayModel, contact: Contact) {
  const pauses = pausesOf(model)
  const id = contact.id
  if (contact.kind !== 'agent' || pauses.isPaused(id) || pauses.isBusy(id)) return
  pauses.setProblem(id, null)
  const reason = pausingUnavailable(model)
  if (reason) return pauses.setProblem(id, reason)
  const connection = model.connection
  pauses.setBusy(id, true)
  try {
    // Another device may have paused it already, and this page not read that yet: those routines
    // are off by now, so only its copy knows they were on.
    let held: string[] = []
    const link = model.onlineLink
    if (link) {
      try {
        held = (await PauseCopies.current(link, profileOf(contact)))?.routines ?? []
      } catch (error) {
        if (stillOn(model, connection)) pauses.setProblem(id, `Couldn’t pause ${contact.name}: ${describeError(error)} Nothing changed.`)
        return
      }
    }
    if (!stillOn(model, connection)) return
    // A fresh read of its own, never a list that may be old: a routine just turned off elsewhere
    // mustn't be saved as on.
    const list = routinesOf(model, contact)
    try {
      await list.reload()
    } catch {
      if (stillOn(model, connection)) pauses.setProblem(id, `Couldn’t pause ${contact.name}: its routines couldn’t be read. Nothing changed.`)
      return
    }
    if (!stillOn(model, connection)) return
    // Saved first: if the page closes half-way, the next roster read finishes it and still knows.
    held = union(
      held,
      list.routines.filter((routine) => routine.isOn && !routine.isFinished).map((routine) => routine.id)
    )
    pauses.set(id, { since: Date.now(), heldRoutines: held })
    await hold(model, pauses, contact, list, connection)
    if (!stillOn(model, connection)) return
    await stopWork(model, contact)
    if (!stillOn(model, connection)) return
    await copyPause(model, pauses, contact)
  } finally {
    pauses.setBusy(id, false)
  }
}

/**
 * Resumes `contact`: turns back on the routines its pause turned off, those still there and still
 * off. A routine you turned off yourself was never held, so it stays off.
 */
export async function resumeBot(model: GatewayModel, contact: Contact) {
  const pauses = pausesOf(model)
  const id = contact.id
  if (!pauses.isPaused(id) || pauses.isBusy(id)) return
  pauses.setProblem(id, null)
  const reason = pausingUnavailable(model)
  if (reason) return pauses.setProblem(id, reason)
  const connection = model.connection
  pauses.setBusy(id, true)
  try {
    pauses.update(id, (pause) => ({ ...pause, isResuming: true }))
    await finishResume(model, pauses, contact, connection)
    if (!stillOn(model, connection)) return
    // Pause Every Bot's hold on new helpers covers every Bot, this one too, so it ends with the
    // first Bot resumed.
    if (pauses.holdsHelpers) await holdHelpers(model, pauses, false)
  } finally {
    pauses.setBusy(id, false)
  }
}

/**
 * Pauses every Bot that isn't, one after another. Only once every one paused cleanly does it also
 * hold new helpers on the whole gateway (`delegation.pause`): a Bot left running would otherwise be
 * refused them with nothing saying why.
 */
export async function pauseEveryBot(model: GatewayModel) {
  const pauses = pausesOf(model)
  const connection = model.connection
  for (const bot of pausableBots(model)) {
    if (!stillOn(model, connection)) return
    if (!pauses.isPaused(bot.id)) await pauseBot(model, bot)
  }
  if (!stillOn(model, connection)) return
  const clean = pausableBots(model).every((bot) => pauses.pause(bot.id)?.isSettled === true && pauses.problem(bot.id) === undefined)
  if (clean) await holdHelpers(model, pauses, true)
}

/** Resumes every paused Bot, and lets helpers start again if Pause Every Bot held them. */
export async function resumeEveryBot(model: GatewayModel) {
  const pauses = pausesOf(model)
  const connection = model.connection
  for (const bot of pausableBots(model)) {
    if (!stillOn(model, connection)) return
    if (pauses.isPaused(bot.id)) await resumeBot(model, bot)
  }
  if (stillOn(model, connection)) await holdHelpers(model, pauses, false)
}

// MARK: - Steps

/** Turns off the routines the pause holds. Settled once each is off, or gone. */
async function hold(model: GatewayModel, pauses: BotPauses, contact: Contact, list: RoutineList, connection: number) {
  const pause = pauses.pause(contact.id)
  if (!pause) return
  const failed = await list.switchRoutines(pause.heldRoutines, false, () => stillOn(model, connection))
  if (!stillOn(model, connection)) return
  if (failed.size === 0) pauses.update(contact.id, (paused) => ({ ...paused, isSettled: true }))
  else pauses.setProblem(contact.id, routineProblem(failed, true))
}

/**
 * Stops the reply, goal, helpers and commands. Its Bot Chat is the same session on every device, so
 * a reply started on another device stops too. One not open here (a hidden Bot's) is interrupted by
 * its ID.
 */
async function stopWork(model: GatewayModel, contact: Contact) {
  const thread = model.existingThread(contact.id)
  if (thread && (thread.sessionId !== null || model.isDemo)) return stopForPause(model, thread)
  const link = model.onlineLink
  if (model.isDemo || !link || !contact.chatId) return
  await link.request('session.interrupt', { session_id: contact.chatId, profile: profileOf(contact) }).catch(() => undefined)
}

/** Hermes leaves an ID out of some helpers; this page names those by their place (`root:0:…`), and they end with their turn. */
const unnamedHelper = /^[^:]*:\d+:/

/** ChatThread+Pause.swift's `stopForPause`. */
async function stopForPause(model: GatewayModel, thread: ChatThread) {
  // Stop Goal holds the queue and stops the reply too. Without a goal, Stop does.
  if (thread.goal?.status === 'active') thread.stopGoal()
  else if (thread.state.isRunning) thread.stop()
  const sessionId = thread.sessionId
  const link = model.onlineLink
  if (model.isDemo || sessionId === null || !link) return
  // Helpers that outlive their turn run on after the reply stops.
  for (const helper of thread.state.live.helpers) {
    if (helper.status !== 'running' || unnamedHelper.test(helper.id)) continue
    await link.request('subagent.interrupt', { session_id: sessionId, subagent_id: helper.id }).catch(() => undefined)
  }
  if (!thread.runningProcesses.length) return
  // Every command this chat started, in one call: the Webapp scopes `process.stop` to the session.
  try {
    await link.request('process.stop', { session_id: sessionId })
  } catch {
    // Listed again below; what's still running shows in the chat.
  }
  thread.checkProcesses()
}

async function finishResume(model: GatewayModel, pauses: BotPauses, contact: Contact, connection: number) {
  const id = contact.id
  const pause = pauses.pause(id)
  if (!pause) return
  let held = pause.heldRoutines
  // The gateway's copy goes first, guarded by its revision: another device's pause may hold
  // routines this one never saw, and a copy left behind would pause the Bot again.
  const link = model.onlineLink
  if (link) {
    try {
      const theirs = await PauseCopies.take(link, profileOf(contact))
      if (!stillOn(model, connection)) return
      held = union(held, theirs)
      pauses.update(id, (paused) => ({ ...paused, heldRoutines: held, isOnGateway: false }))
    } catch (error) {
      if (!stillOn(model, connection)) return
      // A gateway that never took a copy has none to leave behind.
      if (pause.isOnGateway) return pauses.setProblem(id, `Couldn’t resume ${contact.name}: ${describeError(error)}`)
    }
  }
  const list = routinesOf(model, contact)
  try {
    await list.reload()
  } catch {
    if (!stillOn(model, connection)) return
    pauses.update(id, (paused) => ({ ...paused, isResuming: false }))
    return pauses.setProblem(id, `Couldn’t resume ${contact.name}: its routines couldn’t be read. Try again.`)
  }
  if (!stillOn(model, connection)) return
  const failed = await list.switchRoutines(held, true, () => stillOn(model, connection))
  if (!stillOn(model, connection)) return
  if (failed.size) {
    pauses.update(id, (paused) => ({ ...paused, heldRoutines: held.filter((routine) => failed.has(routine)), isResuming: false }))
    pauses.setProblem(id, routineProblem(failed, false))
    await copyPause(model, pauses, contact)
    return
  }
  pauses.set(id, null)
}

/** Keeps a copy on the gateway for your other devices, merged with any copy another device made meanwhile. A gateway that won't take one leaves the pause in this browser alone. */
async function copyPause(model: GatewayModel, pauses: BotPauses, contact: Contact) {
  const pause = pauses.pause(contact.id)
  const link = model.onlineLink
  if (!pause || pause.isOnGateway || pause.isResuming || !link) return
  const connection = model.connection
  let saved
  try {
    saved = await PauseCopies.merge(link, profileOf(contact), pause)
  } catch {
    return
  }
  if (!stillOn(model, connection)) return
  pauses.update(contact.id, (paused) => ({
    ...paused,
    heldRoutines: union(paused.heldRoutines, saved.heldRoutines),
    since: Math.min(paused.since, saved.since),
    isOnGateway: true
  }))
}

/** Hermes's hold on new helpers covers the whole gateway and lasts until it restarts. Only a hold Pause Every Bot made is lifted, never one set elsewhere. */
async function holdHelpers(model: GatewayModel, pauses: BotPauses, held: boolean) {
  const link = model.onlineLink
  if (!link || held === pauses.holdsHelpers) return
  const connection = model.connection
  if (held) {
    // Already held by someone else: theirs to lift.
    const status = await link.request<{ paused?: unknown }>('delegation.status').catch(() => null)
    if (status?.paused !== false || !stillOn(model, connection)) return
    // Saved first, so a reload still knows to lift it.
    pauses.setHoldsHelpers(true)
    const answer = await link.request<{ paused?: unknown }>('delegation.pause', { paused: true }).catch(() => null)
    if (stillOn(model, connection) && answer?.paused !== true) pauses.setHoldsHelpers(false)
  } else {
    const answer = await link.request('delegation.pause', { paused: false }).then(
      () => true,
      () => false
    )
    if (answer && stillOn(model, connection)) pauses.setHoldsHelpers(false)
  }
}

function routineProblem(failed: Map<string, string>, pausing: boolean): string {
  const reason = [...failed.values()][0] ?? ''
  return pausing
    ? `${failed.size} of its routines didn’t turn off: ${reason}. It tries again later.`
    : `${failed.size} of its routines didn’t turn back on: ${reason}. Resume tries again.`
}

// MARK: - After a reload, and other devices

/** A roster row's name and the gateway's copy of its pause. */
export interface PauseRow {
  name: string
  pause?: PauseCopy
}

/**
 * Takes in the pauses the gateway keeps: one made on another device shows here, and one another
 * device resumed goes. A pause made here that the gateway never took stays, and so does any change
 * made here after the read was sent (`sentAt`), which it can't know of.
 */
export function adoptGatewayPauses(pauses: BotPauses, rows: PauseRow[], sentAt = Infinity) {
  for (const row of rows) {
    const id = row.name
    if (pauses.isBusy(id) || (pauses.changedAt.get(id) ?? -Infinity) >= sentAt) continue
    const local = pauses.pause(id)
    if (row.pause) {
      if (!local) pauses.set(id, pauseFromCopy(row.pause))
    } else if (local?.isOnGateway && !local.isResuming) {
      pauses.set(id, null)
    }
  }
}

/**
 * Finishes what a reload or a lost link left half-done: a pause whose routines didn't all turn off,
 * a resume that didn't finish, a hold on helpers Resume All didn't lift. Called with the roster, at
 * most every few minutes.
 */
export function settlePauses(model: GatewayModel, now = Date.now()) {
  const pauses = pausesOf(model)
  if (model.isDemo || !model.onlineLink) return
  if (pauses.lastSettle !== null && now - pauses.lastSettle < pauseSettleMs) return
  const bots = pausableBots(model)
  const unsettled = bots.filter((bot) => {
    const pause = pauses.pause(bot.id)
    if (!pause || pauses.isBusy(bot.id)) return false
    return pause.isResuming || !pause.isSettled || !pause.isOnGateway
  })
  // Pause Every Bot's hold lasts only while every Bot is paused.
  const liftHelpers = pauses.holdsHelpers && !bots.every((bot) => pauses.isPaused(bot.id))
  if (!unsettled.length && !liftHelpers) return
  pauses.lastSettle = now
  const connection = model.connection
  void (async () => {
    for (const bot of unsettled) {
      if (!stillOn(model, connection)) return
      await settle(model, pauses, bot, connection)
    }
    if (liftHelpers && stillOn(model, connection)) await holdHelpers(model, pauses, false)
  })()
}

async function settle(model: GatewayModel, pauses: BotPauses, bot: Contact, connection: number) {
  const pause = pauses.pause(bot.id)
  if (!pause || pauses.isBusy(bot.id)) return
  pauses.setBusy(bot.id, true)
  try {
    if (pause.isResuming) return await finishResume(model, pauses, bot, connection)
    if (!pause.isSettled) {
      const list = routinesOf(model, bot)
      try {
        await list.reload()
      } catch {
        return
      }
      if (!stillOn(model, connection)) return
      await hold(model, pauses, bot, list, connection)
    }
    if (stillOn(model, connection)) await copyPause(model, pauses, bot)
  } finally {
    pauses.setBusy(bot.id, false)
  }
}

followRosterPauses((model, pauses, { rows, sentAt }) => {
  adoptGatewayPauses(pauses, rows, sentAt)
  settlePauses(model)
})
