/**
 * Port of HermesKit/Stores/AppModel+BringOver.swift: bringing Bots over from another bot. Hermes's
 * importer (`hermes migrate`) has no Webapp route and no preview a program can read (`--dry-run`
 * prints text, `--yes` applies), so the main Bot, the `default` profile, runs it in its chat, where
 * you see each command and approve it. For Grok Bot the app reads the export files itself for the
 * preview, and sends them with the message.
 *
 * A Grok Bot import is kept, in this browser, until its Bots are here and you've seen them.
 */
import { local } from '@/lib/storage'
import { GatewayStore } from '@/model/gateway/store'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { grokBotImportMessage, isImportedAs, listed } from '@/model/bringOver/bringOverSource'
import type { GrokBotPreview } from '@/model/bringOver/grokBotExport'
import type { Attachment } from '@/model/chat/attachment'
import { installUsualPluginInto } from '@/model/checkup/usualPluginInstall'
import { type Contact, isMainBot } from '@/model/contact'
import { mainBotState, sendToMainBot } from '@/model/mainBot'
import { Observable } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { Routine } from '@/model/routines/routine'

/** A Grok Bot import the main Bot is running, kept until its Bots are here and you've seen them. */
export interface BringingOver {
  /** The gateway it runs on. */
  gateway: string
  /** The exported Bots' names. */
  bots: string[]
  notes: number
  skills: number
  routines: number
  /** What won't come over, one line each, for Ask Hermes. */
  leftBehind: string[]
  /** The same, short: "Slack and GitHub triggers". */
  leftBehindLine: string
  startedAt: number
}

/** The import's Bots, here. */
export interface BringOverArrival {
  moving: BringingOver
  bots: Contact[]
}

/** "Scout and Penny". */
export function arrivalNames(arrival: BringOverArrival): string {
  return listed(arrival.bots.map((bot) => bot.name))
}

const key = 'bringOver.pending'

/** The import in progress, in this browser. The demo's lasts as long as the page. */
class BringOverStore extends Observable {
  private demo: BringingOver | null = null

  get pending(): BringingOver | null {
    if (this.demo) return this.demo
    const saved = local.getJSON<BringingOver | null>(key, null)
    return saved && typeof saved.gateway === 'string' && Array.isArray(saved.bots) ? saved : null
  }

  set(value: BringingOver | null, isDemo: boolean) {
    if (isDemo) this.demo = value
    else {
      this.demo = null
      local.setJSON(key, value ?? undefined)
    }
    this.changed()
  }
}

export const bringOverStore = new BringOverStore()

// Signed out: an import there is no longer anyone's to see.
GatewayStore.onWipe((gatewayId) => {
  if (local.getJSON<BringingOver | null>(key, null)?.gateway === gatewayId) local.set(key, null)
})

/**
 * The demo's main Bot plays the import instead of sending it (`src/demo/bringOver.ts`); true when
 * it did. Its two exports, Scout's and Penny's, are `demoBringOverFiles`.
 */
export const demoBringOver: { play: ((gateway: GatewayModel, preview: GrokBotPreview, text: string, files: Attachment[]) => boolean) | null; files: Attachment[] } = {
  play: null,
  files: []
}

/** Sends the export files to the main Bot with the import message, and remembers the import until its Bots are here (`bringOverArrival`). Throws with words to show. */
export async function bringOverGrokBots(gateway: GatewayModel, preview: GrokBotPreview, files: Attachment[]): Promise<Contact> {
  const text = grokBotImportMessage(preview.bots)
  let bot: Contact
  const state = mainBotState(gateway)
  if (gateway.isDemo && state.kind === 'ready' && demoBringOver.play?.(gateway, preview, text, files)) bot = state.bot
  else bot = await sendToMainBot(gateway, text, files)
  bringOverStore.set(
    {
      gateway: gateway.id,
      bots: preview.names,
      notes: preview.notes,
      skills: preview.skills,
      routines: preview.routines,
      leftBehind: preview.leftBehind,
      leftBehindLine: preview.missingLine,
      startedAt: Date.now()
    },
    gateway.isDemo
  )
  return bot
}

/** The import's Bots, once each is in the list and the main Bot's reply has ended (a Bot by that name may have been there before); null until then. */
export function bringOverArrival(gateway: GatewayModel): BringOverArrival | null {
  const moving = bringOverStore.pending
  if (!moving || moving.gateway !== gateway.id) return null
  const main = [...gateway.contacts, ...gateway.hiddenBots].find(isMainBot)
  if (main && gateway.existingThread(main.id)?.state.isRunning) return null
  const bots = [...gateway.contacts, ...gateway.hiddenBots].filter((contact) => contact.kind === 'agent' && !isMainBot(contact))
  const found: Contact[] = []
  for (const name of moving.bots) {
    const bot = bots.find((contact) => isImportedAs(contact, name))
    if (!bot) return null
    found.push(bot)
  }
  return { moving, bots: found }
}

/** You've seen the import's Bots, or set it aside. */
export function finishBringOver(gateway: GatewayModel) {
  bringOverStore.set(null, gateway.isDemo)
}

/**
 * Once the import's Bots are here: gives each the plugin, as a Bot made in the app gets it (when
 * the gateway's Bots have this build's), and reads their routines afresh, for how many are paused.
 */
export async function welcomeArrivals(gateway: GatewayModel, bots: Contact[]) {
  const link = gateway.onlineLink
  if (!gateway.isDemo && link && gateway.http && gateway.plugin.phase === 'ready' && !gateway.plugin.needsUpdate) {
    // In the background: Hermes clones the plugin for each, which can take a while.
    void installUsualPluginInto(
      link,
      gateway.http,
      bots.map((bot) => bot.details?.profile ?? bot.id)
    ).catch(() => undefined)
  }
  await Promise.all(bots.map((bot) => profileFeatures(gateway).routines(bot).refresh()))
}

/** The routines of `bots` that are off and could run again: what the import left paused. */
export function pausedRoutines(gateway: GatewayModel, bots: Contact[]): Routine[] {
  return bots.flatMap((bot) => profileFeatures(gateway).routines(bot).routines.filter((routine) => !routine.isOn && !routine.isFinished))
}

/** Turns on the routines the import left paused, through the routines API, and answers how many it asked for. A refusal shows on that Bot's Routines tab, as a switch's does. */
export function turnOnRoutines(gateway: GatewayModel, bots: Contact[]): number {
  let count = 0
  for (const bot of bots) {
    const list = profileFeatures(gateway).routines(bot)
    for (const routine of list.routines.filter((item) => !item.isOn && !item.isFinished)) {
      list.setOn(true, routine)
      count += 1
    }
  }
  return count
}
