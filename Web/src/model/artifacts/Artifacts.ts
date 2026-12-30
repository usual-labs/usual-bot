/**
 * The artifacts of a gateway's Bots, each Bot's made when first asked for (`BotArtifacts`). Here is what tells
 * them that something moved: the link, a turn that made or changed one, and a routine that finished.
 */
import { field, str } from '@/gateway/json'
import { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { artifactCopies, type CopyStore } from '@/model/artifacts/copies'
import { type ArtifactSource, GatewayArtifacts, type WaitingTab } from '@/model/artifacts/source'
import { makeArtifactTool } from '@/model/chat/madeArtifacts'
import { type Contact, profileOf } from '@/model/contact'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const changingTools: ReadonlySet<string> = new Set([makeArtifactTool, 'artifact_data'])
/** The gateway says `cron.changed` several times as a routine starts and ends. */
const routineDelayMs = 1_500

export class Artifacts {
  /** Hears of tabs a Bot opened while no app was there (`openedTabs.ts`). */
  tabsWaiting: ((profile: string, tabs: WaitingTab[]) => void) | null = null
  private readonly bots = new Map<string, BotArtifacts>()
  private readonly sources = new Map<string, ArtifactSource>()

  /** `demo`: the demo's own, in place of a gateway's and of what this device kept. */
  constructor(
    private readonly model: GatewayModel,
    private readonly demo: ((profile: string) => ArtifactSource) | null = null,
    private readonly copies: CopyStore | null = model.isDemo ? null : artifactCopies
  ) {}

  of(bot: string | Contact): BotArtifacts {
    const profile = typeof bot === 'string' ? bot : profileOf(bot)
    let artifacts = this.bots.get(profile)
    if (!artifacts) {
      const { model } = this
      artifacts = new BotArtifacts({ gatewayId: model.id, profile, source: () => this.source(profile), copies: this.copies, tabsWaiting: (tabs) => this.tabsWaiting?.(profile, tabs) })
      this.bots.set(profile, artifacts)
    }
    return artifacts
  }

  /** The demo has no link, and says so only when it shows what being offline is like. */
  private get isOnline(): boolean {
    const { model, demo } = this
    return demo ? model.linkState.kind !== 'offline' : model.onlineLink !== null && model.http !== null
  }

  /** What's asked about a Bot's; `null` while its gateway can't be reached. */
  source(profile: string): ArtifactSource | null {
    const { model, demo } = this
    if (!this.isOnline) return null
    let source = this.sources.get(profile)
    if (!source) {
      source = demo ? demo(profile) : new GatewayArtifacts(model.id, profile, model.http!, model.openSocket)
      this.sources.set(profile, source)
    }
    return source
  }

  // MARK: - What moves

  /** Follows the gateway while it's in use. Answers the way to stop. */
  follow(): () => void {
    const { model } = this
    let running = model.runningRoutineProfiles
    let soon: ReturnType<typeof setTimeout> | undefined
    const stops = [
      model.events.on('online', () => this.each((bot) => bot.linkMoved(true, true))),
      model.subscribe(() => {
        const { isOnline } = this
        this.each((bot) => bot.linkMoved(isOnline))
        if (running === model.runningRoutineProfiles) return
        const ended = [...running].filter((profile) => !model.runningRoutineProfiles.has(profile))
        running = model.runningRoutineProfiles
        for (const profile of ended) this.bots.get(profile)?.mayHaveChanged()
      }),
      model.events.on('event', (event) => {
        if ((event.type as string) === 'cron.changed') {
          clearTimeout(soon)
          soon = setTimeout(() => this.each((bot) => bot.mayHaveChanged()), routineDelayMs)
        } else if (event.session_id) this.heard(event.type, event.payload, event.session_id)
      }),
      () => clearTimeout(soon)
    ]
    return () => stops.forEach((stop) => stop())
  }

  /** A Bot's chat went on: it may be making one, or have changed one's data. */
  private heard(type: string, payload: unknown, session: string) {
    const isCall = type === 'tool.start' || type === 'tool.complete'
    if ((!isCall && type !== 'message.complete') || (isCall && !changingTools.has(str(field(payload, 'name')) ?? ''))) return
    const thread = this.model.allThreads.find(({ sessionId }) => sessionId === session)
    const contact = thread && this.model.contact(thread.contactId)
    if (!contact) return
    const bot = this.of(contact)
    bot.setMaking(this.beingMade(bot.profile))
    if (type === 'tool.complete') void bot.refresh()
    else if (type === 'message.complete') bot.mayHaveChanged()
  }

  /** What a Bot's running turns are writing, in its chat and its side chats. */
  private beingMade(profile: string): ReadonlySet<string> {
    const { model } = this
    const threads = model.allThreads.filter(({ contactId }) => {
      const contact = model.contact(contactId)
      return contact !== null && profileOf(contact) === profile
    })
    return new Set(threads.flatMap(({ state }) => state.live.artifacts.list.filter(({ isBusy }) => isBusy).map(({ id }) => id)))
  }

  private each(act: (bot: BotArtifacts) => void) {
    for (const bot of [...this.bots.values()]) act(bot)
  }

  // MARK: - The offline copy

  /** Each Bot's list, for the offline copy; `undefined` with none. */
  get kept(): unknown {
    const lists = [...this.bots].flatMap(([profile, bot]) => (bot.kept === null ? [] : [[profile, bot.kept] as const]))
    return lists.length === 0 ? undefined : Object.fromEntries(lists)
  }

  restore(kept: unknown) {
    if (typeof kept !== 'object' || kept === null) return
    for (const [profile, list] of Object.entries(kept)) this.of(profile).restore(list)
  }
}

const made = new WeakMap<GatewayModel, Artifacts>()

/** A gateway's artifacts, made the first time they're asked for. */
export function artifactsOf(model: GatewayModel): Artifacts {
  let artifacts = made.get(model)
  if (!artifacts) made.set(model, (artifacts = new Artifacts(model)))
  return artifacts
}

/** The demo's own artifacts, before anything asks for them. */
export function showDemoArtifacts(model: GatewayModel, source: (profile: string) => ArtifactSource, copies: CopyStore) {
  made.set(model, new Artifacts(model, source, copies))
}

attachToGateways((model) => artifactsOf(model).follow())
