/**
 * Follows the gateway in use: reports which chat you're reading (`PresenceReporter`), and says what Bots
 * did while you weren't looking where the gateway doesn't push it (in the window while you're in the app,
 * a notification otherwise). Keeps the title and the app icon's badge on the unread count, takes a chat's
 * notifications down once it's read, and opens the chat a notification names (the shell navigates,
 * `events.open`). Answers a request picked on a notification's buttons (answers.ts).
 */
import { gatewayFetch } from '@/api'
import { displayAddress } from '@/gateway/errors'
import { gatewayHTTP, type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { desktop } from '@/lib/desktop'
import { idleSeconds } from '@/lib/idle'
import type { AppModel } from '@/model/AppModel'
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import { Emitter } from '@/model/emitter'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { otherPages, type OtherPages } from '@/model/gateway/otherPages'
import { GatewayStore } from '@/model/gateway/store'
import { type AlertWords, alertWay, alertWords, badgeCount, chatTag } from '@/model/notifications/alerts'
import { type NotificationChoices, notificationChoices } from '@/model/notifications/choices'
import { setTitleBadge } from '@/model/notifications/pageTitle'
import { type PresenceInputs, type PresenceSender, PresenceReporter, presenceOf } from '@/model/notifications/presence'
import { desktopShelf, noShelf } from '@/model/notifications/desktop'
import { forgetOldMac, leaveGateway } from '@/model/notifications/device'
import { type NotificationHome, windowHome } from '@/model/notifications/home'
import { Later } from '@/model/notifications/later'
import { NotificationPictures } from '@/model/notifications/pictures'
import { aboutChat, gatewaysShown, type NotificationShelf } from '@/model/notifications/shelf'
import { alertsOf } from '@/model/notifications/alertRules'
import { actionsFor, answerWhenLoaded, askFor, notAnswerable, type NotificationOutcome, outcomeWords, parseResponse, responseOn, typedAnswer } from '@/model/notifications/answers'
import { Observable } from '@/model/observable'
import { waitingCount, waitingLead } from '@/model/sidebar/waiting'
import { watch } from '@/model/watch/watch'

export interface NotificationCenterEvents {
  /** Say it in the window: a toast with a way to the chat. */
  inTab: { gatewayId: string; contact: Contact; alert: AgentAlert; words: AlertWords }
  /** An alert that no longer stands (answered, timed out, withdrawn). */
  withdrawn: string
  /** A chat was read, or a gateway left (`contactId: null`): its alerts go. */
  cleared: { gatewayId: string; contactId: string | null }
  /** A notification was clicked: open this chat on this gateway (`null`: just show the app). */
  open: { gatewayId: string | null; chat: string | null; inbox?: boolean }
}

export interface NotificationCenterOptions {
  choices?: NotificationChoices
  /** Whether the system lets the app notify. Always on the Mac, where System Settings decides after. */
  canNotify?: () => boolean
  shelf?: NotificationShelf
  home?: NotificationHome
  presenceSender?: (model: GatewayModel) => PresenceSender
  presenceIntervalMs?: number
  pages?: OtherPages
}

export class NotificationCenter extends Observable {
  readonly events = new Emitter<NotificationCenterEvents>()
  readonly choices: NotificationChoices
  readonly pictures = new NotificationPictures()
  private readonly pages: OtherPages
  private readonly canNotify: () => boolean
  private readonly shelf: NotificationShelf
  private readonly home: NotificationHome
  private readonly presenceSender: (model: GatewayModel) => PresenceSender
  private model: GatewayModel | null = null
  private presence: PresenceReporter | null = null
  private following: Array<() => void> = []
  private offs: Array<() => void> = []
  private scheduled = false
  private lastPresence = ''
  private lastBadge: number | null = null
  private lastRemembered = ''
  private readonly later = new Later()

  constructor(
    readonly app: AppModel,
    private readonly options: NotificationCenterOptions = {}
  ) {
    super()
    this.choices = options.choices ?? notificationChoices
    this.pages = options.pages ?? otherPages
    this.canNotify = options.canNotify ?? (() => false)
    this.shelf = options.shelf ?? noShelf
    this.home = options.home ?? windowHome
    this.presenceSender = options.presenceSender ?? pluginPresence
  }

  start() {
    const app = this.app
    this.offs.push(
      app.events.on('activeChanged', (model) => this.follow(model)),
      app.events.on('alert', ({ gatewayId, contact, alert }) => void this.heard(gatewayId, contact, alert)),
      app.events.on('alertWithdrawn', ({ id }) => void this.withdraw(id)),
      app.events.on('alertsCleared', ({ gatewayId, contactId }) => void this.clear(gatewayId, contactId)),
      this.choices.subscribe(() => this.choicesChanged()),
      app.subscribe(() => this.schedule())
    )
    this.offs.push(
      this.home.listen({
        front: () => this.cameToFront(),
        leaving: () => this.presence?.leave(),
        opened: ({ gateway = null, chat = null, inbox }) => this.events.emit('open', { gatewayId: gateway, chat, ...(inbox ? { inbox: true } : {}) }),
        answered: ({ gateway = null, chat = null, prompt, ask }, picked) => void this.answer(gateway, chat, responseOn({ prompt, ask }, picked))
      })
    )
    this.follow(app.active)
    void this.lookForNews()
  }

  stop() {
    this.follow(null)
    for (const off of this.offs.splice(0)) off()
  }

  // MARK: - The gateway in use

  private follow(model: GatewayModel | null) {
    if (model === this.model) return
    this.presence?.stop()
    this.presence = null
    for (const off of this.following.splice(0)) off()
    this.model = model
    this.lastPresence = ''
    this.lastBadge = null
    if (model) {
      this.following.push(
        model.subscribe(() => this.schedule()),
        alertsOf(model).subscribe(() => this.schedule())
      )
      if (!model.isDemo) {
        this.presence = new PresenceReporter(
          // The window in front says which chat you're reading: they're all this device to the plugin.
          () => (model.plugin.isInstalled && !this.pages.anotherIsFront ? this.choices.deviceId(model.id) : null),
          () => ({ ...presenceInputs(model), atMac: this.hearsHere(model) }),
          this.presenceSender(model),
          this.options.presenceIntervalMs
        )
        this.presence.start()
        this.followOldMac(model)
      }
    }
    this.schedule()
    this.changed()
  }

  /** Each time the plugin's settings are read, in the main window. */
  private followOldMac(model: GatewayModel) {
    const macName = this.home.macName
    if (!macName || this.pages.isOwn) return
    let seen: unknown = null
    const look = () => {
      const { settings } = model.plugin
      if (!settings || settings === seen || !model.http) return
      seen = settings
      void forgetOldMac(model.plugin, model.http, macName)
    }
    this.following.push(model.plugin.subscribe(look))
    look()
  }

  /** A chat's own window leaves alerts and the counts to the main one while that's open. */
  private get leavesToMain(): boolean {
    return this.pages.isOwn && this.pages.hasMain
  }

  /** You're at this Mac and it says what the gateway has to say, so your iPhone can wait. One window says so for all. */
  private hearsHere(model: GatewayModel): boolean {
    return this.home.isAtMac?.() === true && this.choices.notifies(model.id) && !this.leavesToMain
  }

  /** The model changed: what the plugin hears and the badge may have too. Once per turn of the loop. */
  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.modelChanged()
    })
  }

  private modelChanged() {
    const model = this.model
    if (!model) {
      // Signed out of the last one: nothing is unread any more.
      if (this.app.gateways.length === 0 && this.lastBadge !== 0) this.showBadge(0, null)
      return
    }
    const presence = presenceOf({ visible: model.visibleContactId, focused: model.isFocused && !model.isUserAway, idleSeconds: 0, atMac: this.hearsHere(model) })
    const key = JSON.stringify(presence)
    if (key !== this.lastPresence) {
      this.lastPresence = key
      void this.presence?.report()
    }
    this.followBadge(model)
  }

  // MARK: - Badge (`followBadge`)

  /** `null` while the count isn't known yet: before the offline copy or a roster read. Unread replies and what waits on you, of chats that notify of them. */
  badge(model: GatewayModel): number | null {
    if (model.rosterReads === 0 && model.contacts.length === 0) return null
    const rules = alertsOf(model)
    return badgeCount(model, (id) => rules.allows(id, false)) + waitingCount(model, (id) => rules.allows(id, true))
  }

  private followBadge(model: GatewayModel) {
    // Its title is the chat's name alone.
    if (this.pages.isOwn) return
    const count = this.badge(model)
    if (count === null) return
    const rules = alertsOf(model)
    // What waits on you leads the title, unless it's all in the chat on screen.
    this.showBadge(count, waitingLead(model, (id) => rules.allows(id, true)))
    const state = { badge: count, names: Object.fromEntries(this.app.gateways.map((gateway) => [gateway.id, gateway.name || displayAddress(gateway.address)])) }
    const json = JSON.stringify(state)
    if (json !== this.lastRemembered && !model.isDemo) {
      this.lastRemembered = json
      void this.shelf.remember?.(state)
    }
  }

  private showBadge(count: number, lead: string | null) {
    setTitleBadge(count, lead)
    if (count === this.lastBadge) return
    this.lastBadge = count
    this.home.setBadge(count)
  }

  // MARK: - Alerts (`heard`, `clear`)

  private async heard(gatewayId: string, contact: Contact, alert: AgentAlert) {
    const model = this.model?.id === gatewayId ? this.model : null
    // A reply in the chat in front of you, even once you've stepped away: no alert or sound.
    if (alert.kind === 'message' && model?.isPageVisible && model.isFocused && (model.visibleContactId === contact.id || model.sideChats.isOnScreen(contact.id))) return
    // The main window says it, once, and not of a chat you're reading in a window of its own.
    if (this.leavesToMain || (alert.kind === 'message' && this.pages.isReading(gatewayId, contact.id))) return
    const allows = (needsYou: boolean) => !model || alertsOf(model).allows(model.sideChats.ownerOf(contact.id), needsYou)
    const way = alertWay({
      kind: alert.kind,
      wanted: this.choices.isWanted(alert.kind),
      notifies: this.choices.notifies(gatewayId),
      muted: !allows(alert.kind === 'needsYou'),
      heldBack: alert.isComputerAsk === true && !allows(false),
      pushActive: this.home.isPushed?.(gatewayId) === true,
      pageVisible: this.home.isInFront(),
      canNotify: this.canNotify()
    })
    if (way === 'none') return
    const words = alertWords(alert, contact, this.choices.get('previews'))
    if (way === 'inTab') return this.events.emit('inTab', { gatewayId, contact, alert, words })
    // Nobody's at this Mac: your iPhone hears first.
    if (this.home.isAtMac?.() === false && !(await this.later.stands({ gatewayId, chat: contact.id, alertId: alert.id }))) return
    // With more than one gateway, the notification says which one, as the Mac's subtitle does.
    const gateway = this.app.gateways.length > 1 ? this.app.gateways.find((item) => item.id === gatewayId) : undefined
    const named = gateway ? gateway.name || displayAddress(gateway.address) : null
    // A request the app has can be answered from its notification, as a pushed one can.
    const thread = alert.kind === 'needsYou' ? model?.existingThread(contact.id) : null
    let ask = thread ? askFor(thread, alert.id) : null
    // With previews off, a question's buttons would say what was asked.
    if (ask?.kind === 'question' && !this.choices.get('previews')) ask = { kind: 'question', choices: [] }
    const typed = typedAnswer(alert.kind, ask)
    // Previews off leave a message without its picture too.
    const icon = alert.kind === 'message' && this.choices.get('previews') && model ? await this.pictures.of(model, model.contact(model.sideChats.ownerOf(contact.id)) ?? contact, alert.sender) : null
    await this.shelf.show(words.title, {
      ...(named || words.subtitle ? { subtitle: [named, words.subtitle].filter(Boolean).join(' · ') } : {}),
      body: words.body,
      // A result doesn't take the place of what the Bot's chat said, nor of another result.
      tag: alert.inboxResult === undefined ? chatTag(gatewayId, contact.id) : `${chatTag(gatewayId, contact.id)}/${alert.id}`,
      silent: !this.choices.get('sound'),
      data: { gateway: gatewayId, chat: contact.id, kind: alert.kind, alertId: alert.id, ...(alert.sender ? { sender: alert.sender } : {}), ...(ask ? { prompt: alert.id, ask } : {}), ...(alert.inboxResult === undefined ? {} : { inbox: true }) },
      ...(icon ? { icon } : {}),
      ...(ask ? { actions: actionsFor(ask, this.shelf.maxActions ?? 0) } : {}),
      ...(typed ? { typed } : {})
    })
  }

  // MARK: - Answering from a notification

  /** Answers what was picked on a notification, and says how it went when it didn't go. */
  async answer(gatewayId: string | null, chat: string | null, raw: unknown) {
    const response = parseResponse(raw)
    if (!chat || !response) {
      this.events.emit('open', { gatewayId, chat })
      return
    }
    const why = notAnswerable(this.app, gatewayId)
    const model = this.app.active
    const outcome: NotificationOutcome = why !== null || !model ? { kind: 'failed', reason: why ?? '' } : await answerWhenLoaded(model, chat, response)
    watch('notification.answered', { kind: response.kind, how: outcome.kind })
    const words = outcomeWords(outcome, model?.contact(chat)?.name ?? null, response.kind === 'reply')
    if (!words) return
    await this.shelf.show(words.title, { body: words.body, tag: `answer/${gatewayId ?? ''}/${chat}`, silent: !this.choices.get('sound'), data: { gateway: gatewayId, chat } })
  }

  private async withdraw(id: string) {
    this.events.emit('withdrawn', id)
    this.later.drop((about) => about.alertId === id)
    for (const notification of await this.shelf.shown()) if (notification.data?.alertId === id) notification.close()
  }

  /** Takes down what was said about a chat you've now seen, or all of a gateway's (`null`). */
  async clear(gatewayId: string, contactId: string | null) {
    this.events.emit('cleared', { gatewayId, contactId })
    this.later.drop((about) => about.gatewayId === gatewayId && (contactId === null || about.chat === contactId))
    const shown = await this.shelf.shown()
    for (const notification of aboutChat(shown, gatewayId, contactId, this.app.gateways.length)) notification.close()
    await this.lookForNews()
  }

  /** Tells the app which gateways have notifications waiting, for the switcher's dot. */
  async lookForNews() {
    if (this.app.isDemo) return
    this.app.showNews(gatewaysShown(await this.shelf.shown()))
  }

  /** Back to the app: the chat on screen is read, so its notifications go. */
  private cameToFront() {
    const model = this.model
    if (!this.home.isShowing()) return
    // Pushes that came while you were away counted on from the last number set here.
    this.lastBadge = null
    this.schedule()
    if (model?.visibleContactId && model.isShown(model.visibleContactId)) void this.clear(model.id, model.visibleContactId)
    else void this.lookForNews()
  }

  private choicesChanged() {
    this.schedule()
    this.changed()
  }
}

/** What presence says about a gateway's page right now. */
export function presenceInputs(model: GatewayModel): Omit<PresenceInputs, 'atMac'> {
  const names: Record<string, string> = {}
  for (const contact of [...model.contacts, ...model.hiddenBots]) names[contact.id] = contact.name
  return { visible: model.visibleContactId, focused: model.isFocused && !model.isUserAway, idleSeconds: idleSeconds(), names }
}

/** `PUT /presence` on the gateway's plugin; as the page goes, a request that outlives it. */
export function pluginPresence(model: GatewayModel): PresenceSender {
  return {
    async send(body, keepalive) {
      const path = `${model.plugin.path}/presence`
      if (keepalive) {
        await gatewayFetch(model.id, path, { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        return
      }
      const http = model.onlineLink ? model.http : null
      if (!http) throw new Error('offline')
      try {
        const answer = await http<{ synced?: unknown } | null>(path, { method: 'PUT', body })
        model.plugin.reported(null)
        if (typeof answer?.synced === 'number') model.events.emit('settingsSynced', answer.synced)
      } catch (error) {
        if (error instanceof GatewayHTTPFailure) model.plugin.reported(error.status)
        throw error
      }
    }
  }
}

const centers = new WeakMap<AppModel, NotificationCenter>()

/** The app's one notification center, started the first time it's asked for. */
export function notificationCenter(app: AppModel): NotificationCenter {
  let center = centers.get(app)
  if (!center) {
    center = new NotificationCenter(app, desktop ? { canNotify: () => true, shelf: desktopShelf(desktop) } : {})
    centers.set(app, center)
    center.start()
  }
  return center
}

/** Signing out takes this device off the gateway's list first. */
export function forgetOnWipe(makeHTTP: (gatewayId: string) => GatewayHTTP = gatewayHTTP) {
  GatewayStore.onWipe((gatewayId) => leaveGateway(gatewayId, makeHTTP(gatewayId)))
}

forgetOnWipe()
