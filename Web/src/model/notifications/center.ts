/**
 * Port of App/AgentNotifications.swift (`watch`, `heard`, `clear`, `lookForNews`, `followBadge`,
 * the tap handler) and the presence half of HermesKit/Push/PushSettings.swift, for the page.
 *
 * Follows the gateway in use: signs this browser up for its pushes (`PushDevice`), reports which
 * chat you're reading (`PresenceReporter`), and says what Bots did while you weren't looking when
 * push doesn't (in-tab alerts, or the browser's notification while the tab is hidden). Keeps the
 * tab's title and the app icon's badge on the unread count, takes a chat's notifications down once
 * it's read, and opens the chat a notification names (the service worker asks; the shell
 * navigates, `events.open`). Answers a request picked on a notification's buttons (answers.ts).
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
import { browserPush, type PushPlatform } from '@/model/notifications/platform'
import { forgetBrowser, PushDevice } from '@/model/notifications/PushDevice'
import { desktopPush, desktopShelf } from '@/model/notifications/desktop'
import { NotificationPictures } from '@/model/notifications/pictures'
import { aboutChat, browserShelf, gatewaysShown, type NotificationData, type NotificationShelf } from '@/model/notifications/shelf'
import { alertsOf } from '@/model/notifications/alertRules'
import { actionsFor, answerWhenLoaded, askFor, maxActions, notAnswerable, type NotificationOutcome, outcomeWords, parsePendingAnswer, parseResponse, responseOn, typedAnswer } from '@/model/notifications/answers'
import { Observable } from '@/model/observable'
import { waitingCount, waitingLead } from '@/model/sidebar/waiting'
import { watch } from '@/model/watch/watch'

export interface NotificationCenterEvents {
  /** Say it in the tab: a toast with a way to the chat. */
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
  platform?: PushPlatform
  shelf?: NotificationShelf
  presenceSender?: (model: GatewayModel) => PresenceSender
  presenceIntervalMs?: number
  pages?: OtherPages
}

/** What a page says to the service worker, and back (sw.js). */
export interface WorkerMessage {
  type: 'usualbot:open' | 'usualbot:pushed' | 'usualbot:push' | 'usualbot:answer'
  gateway?: string | null
  chat?: string | null
  /** The Inbox rather than the chat, for `usualbot:open`. */
  inbox?: boolean
  /** What was picked on a notification, for `usualbot:answer` (answers.ts `NotificationResponse`). */
  response?: unknown
}

export class NotificationCenter extends Observable {
  readonly events = new Emitter<NotificationCenterEvents>()
  /** This browser with the gateway in use's plugin; `null` while none is in use. */
  device: PushDevice | null = null
  readonly choices: NotificationChoices
  readonly pictures = new NotificationPictures()
  private readonly pages: OtherPages
  private readonly platform: PushPlatform
  private readonly shelf: NotificationShelf
  private readonly presenceSender: (model: GatewayModel) => PresenceSender
  private model: GatewayModel | null = null
  private presence: PresenceReporter | null = null
  private following: Array<() => void> = []
  private offs: Array<() => void> = []
  private scheduled = false
  private lastPresence = ''
  private lastBadge: number | null = null
  private lastRemembered = ''

  constructor(
    readonly app: AppModel,
    private readonly options: NotificationCenterOptions = {}
  ) {
    super()
    this.choices = options.choices ?? notificationChoices
    this.pages = options.pages ?? otherPages
    this.platform = options.platform ?? browserPush
    this.shelf = options.shelf ?? browserShelf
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
    if (typeof window !== 'undefined') {
      const front = () => this.cameToFront()
      const leaving = () => this.presence?.leave()
      const message = (event: MessageEvent) => this.workerSaid(event.data as WorkerMessage)
      document.addEventListener('visibilitychange', front)
      window.addEventListener('focus', front)
      window.addEventListener('pagehide', leaving)
      navigator.serviceWorker?.addEventListener('message', message)
      // Usual Bot Desktop's notifications say they were clicked through the app, not a service worker.
      const offDesktop = desktop?.onNotificationClick((data) => this.workerSaid({ type: 'usualbot:open', ...(data as NotificationData) }))
      const offAnswers = desktop?.onNotificationAnswer?.(({ data, action, text }) => {
        const { gateway = null, chat = null, prompt, ask } = data as NotificationData
        void this.answer(gateway, chat, responseOn({ prompt, ask }, { action, text }))
      })
      this.offs.push(() => {
        offDesktop?.()
        offAnswers?.()
        document.removeEventListener('visibilitychange', front)
        window.removeEventListener('focus', front)
        window.removeEventListener('pagehide', leaving)
        navigator.serviceWorker?.removeEventListener('message', message)
      })
    }
    this.follow(app.active)
    void this.lookForNews()
    void this.takeKeptAnswer()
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
    this.device = null
    this.lastPresence = ''
    this.lastBadge = null
    if (model) {
      const device = new PushDevice({
        gatewayId: model.id,
        plugin: model.plugin,
        http: () => (model.onlineLink ? model.http : null),
        choices: this.choices,
        platform: this.platform,
        silenced: () => alertsOf(model).silenced()
      })
      this.device = device
      const rules = alertsOf(model)
      this.following.push(
        // Each read of the plugin (every time the link comes up) signs this browser up again.
        model.plugin.subscribe(() => void device.refresh()),
        device.subscribe(() => this.changed()),
        model.subscribe(() => this.schedule()),
        // A plugin that doesn't keep each chat's rules hears the chats silenced here as this browser's mute list.
        rules.subscribe(() => {
          if (!device.isDemo) void device.saveChoices().catch(() => undefined)
          this.schedule()
        })
      )
      if (model.isDemo) {
        device.showDemo()
      } else {
        void device.refresh()
        this.presence = new PresenceReporter(
          // The page in front says which chat you're reading: they're all this browser to the plugin.
          () => (model.plugin.isInstalled && !this.pages.anotherIsFront ? device.deviceId : null),
          () => presenceInputs(model),
          this.presenceSender(model),
          this.options.presenceIntervalMs
        )
        this.presence.start()
      }
    }
    this.schedule()
    this.changed()
  }

  /** A chat's own window leaves alerts and the counts to the main one while that's open. */
  private get leavesToMain(): boolean {
    return this.pages.isOwn && this.pages.hasMain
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
    if (!model) return
    const presence = presenceOf({ visible: model.visibleContactId, focused: model.isFocused && !model.isUserAway, idleSeconds: 0 })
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
    // Its title is the chat's name alone, as the Mac's.
    if (this.pages.isOwn) return
    const count = this.badge(model)
    if (count === null) return
    const rules = alertsOf(model)
    // What waits on you leads the title, unless it's all in the chat on screen.
    setTitleBadge(count, waitingLead(model, (id) => rules.allows(id, true)))
    if (count !== this.lastBadge) {
      this.lastBadge = count
      const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> })
      if (desktop) desktop.setBadge(count)
      else if (count > 0) void nav?.setAppBadge?.(count).catch(() => undefined)
      else void nav?.clearAppBadge?.().catch(() => undefined)
    }
    const state = { badge: count, names: Object.fromEntries(this.app.gateways.map((gateway) => [gateway.id, gateway.name || displayAddress(gateway.address)])) }
    const json = JSON.stringify(state)
    if (json !== this.lastRemembered && !model.isDemo) {
      this.lastRemembered = json
      void this.shelf.remember(state)
    }
  }

  // MARK: - Alerts (`heard`, `clear`)

  private async heard(gatewayId: string, contact: Contact, alert: AgentAlert) {
    const model = this.model?.id === gatewayId ? this.model : null
    // A reply in the chat in front of you, even once you've stepped away: no alert or sound.
    if (alert.kind === 'message' && model?.isPageVisible && model.isFocused && model.visibleContactId === contact.id) return
    // The main window says it, once, and not of a chat you're reading in a window of its own.
    if (this.leavesToMain || (alert.kind === 'message' && this.pages.isReading(gatewayId, contact.id))) return
    const allows = (needsYou: boolean) => !model || alertsOf(model).allows(contact.id, needsYou)
    const way = alertWay({
      kind: alert.kind,
      wanted: this.choices.isWanted(alert.kind),
      notifies: this.choices.notifies(gatewayId),
      muted: !allows(alert.kind === 'needsYou'),
      heldBack: alert.isComputerAsk === true && !allows(false),
      pushActive:
        this.device?.gatewayId === gatewayId &&
        !this.device.isDemo &&
        this.device.pushesNow(presenceOf({ visible: null, focused: (this.model?.isFocused && !this.model.isUserAway) ?? false, idleSeconds: idleSeconds() }).active),
      // Usual Bot Desktop's window can show behind another app: it notifies as the Mac app does, unless it's in front.
      pageVisible: typeof document === 'undefined' || (document.visibilityState === 'visible' && (!desktop || document.hasFocus())),
      canNotify: this.platform.permission() === 'granted'
    })
    if (way === 'none') return
    const words = alertWords(alert, contact, this.choices.get('previews'))
    if (way === 'inTab') return this.events.emit('inTab', { gatewayId, contact, alert, words })
    // With two gateways, the notification says which one, as the Mac's subtitle does.
    const gateway = this.app.gateways.length > 1 ? this.app.gateways.find((item) => item.id === gatewayId) : undefined
    const named = gateway ? gateway.name || displayAddress(gateway.address) : null
    // A request this tab shows can be answered from its notification, as a pushed one can.
    const thread = alert.kind === 'needsYou' ? model?.existingThread(contact.id) : null
    let ask = thread ? askFor(thread, alert.id) : null
    // With previews off, a question's buttons would say what was asked.
    if (ask?.kind === 'question' && !this.choices.get('previews')) ask = { kind: 'question', choices: [] }
    const typed = typedAnswer(alert.kind, ask)
    // Previews off leave a message without its picture too, as the Mac does.
    const icon = alert.kind === 'message' && this.choices.get('previews') && model ? await this.pictures.of(model, contact, alert.sender) : null
    await this.shelf.show(words.title, {
      ...(named || words.subtitle ? { subtitle: [named, words.subtitle].filter(Boolean).join(' · ') } : {}),
      body: words.body,
      // A result doesn't take the place of what the Bot's chat said, nor of another result.
      tag: alert.inboxResult === undefined ? chatTag(gatewayId, contact.id) : `${chatTag(gatewayId, contact.id)}/${alert.id}`,
      silent: !this.choices.get('sound'),
      data: { gateway: gatewayId, chat: contact.id, kind: alert.kind, alertId: alert.id, ...(ask ? { prompt: alert.id, ask } : {}), ...(alert.inboxResult === undefined ? {} : { inbox: true }) },
      ...(icon ? { icon } : {}),
      ...(ask ? { actions: actionsFor(ask, this.shelf.maxActions ?? maxActions()) } : {}),
      ...(typed ? { typed } : {})
    })
  }

  // MARK: - Answering from a notification

  /** The answer sw.js kept when it opened this tab for one. */
  private async takeKeptAnswer() {
    const kept = parsePendingAnswer(await this.shelf.takeAnswer?.().catch(() => null))
    if (!kept) return
    // The tab is still switching to the gateway its address names.
    await this.untilActive(kept.gateway)
    await this.answer(kept.gateway, kept.chat, kept.response)
  }

  private async untilActive(gatewayId: string | null, limitMs = 10_000) {
    const deadline = Date.now() + limitMs
    while (Date.now() < deadline && !(gatewayId === null ? this.app.active : this.app.active?.id === gatewayId)) await new Promise((resolve) => setTimeout(resolve, 200))
  }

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
    for (const notification of await this.shelf.shown()) if (notification.data?.alertId === id) notification.close()
  }

  /** Takes down what was said about a chat you've now seen, or all of a gateway's (`null`). */
  async clear(gatewayId: string, contactId: string | null) {
    this.events.emit('cleared', { gatewayId, contactId })
    const shown = await this.shelf.shown()
    for (const notification of aboutChat(shown, gatewayId, contactId, this.app.gateways.length)) notification.close()
    await this.lookForNews()
  }

  /** Tells the app which gateways have notifications waiting, for the switcher's dot. */
  async lookForNews() {
    if (this.app.isDemo) return
    this.app.showNews(gatewaysShown(await this.shelf.shown()))
  }

  /** Back to the tab: the chat on screen is read, so its notifications go, and permission may have changed in the browser's settings. */
  private cameToFront() {
    const model = this.model
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    if (model?.visibleContactId && model.isShown(model.visibleContactId)) void this.clear(model.id, model.visibleContactId)
    else void this.lookForNews()
    if (this.device && !this.device.isDemo && this.platform.permission() !== this.device.permission) void this.device.refresh()
  }

  private workerSaid(message: WorkerMessage | null) {
    if (!message || typeof message !== 'object') return
    if (message.type === 'usualbot:open') this.events.emit('open', { gatewayId: message.gateway ?? null, chat: message.chat ?? null, ...(message.inbox ? { inbox: true } : {}) })
    else if (message.type === 'usualbot:pushed') void this.lookForNews()
    else if (message.type === 'usualbot:answer') void this.answer(message.gateway ?? null, message.chat ?? null, message.response)
  }

  /** A choice changed: the gateway hears it. Turning a gateway's notifications on or off goes through `PushDevice`, which signs up or leaves. */
  private choicesChanged() {
    const device = this.device
    if (device && !device.isDemo) void device.saveChoices().catch(() => undefined)
    this.schedule()
    this.changed()
  }
}

/** What presence says about a gateway's page right now. */
export function presenceInputs(model: GatewayModel): PresenceInputs {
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
        await http(path, { method: 'PUT', body })
        model.plugin.reported(null)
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
    center = new NotificationCenter(app, desktop ? { platform: desktopPush, shelf: desktopShelf(desktop) } : {})
    centers.set(app, center)
    center.start()
  }
  return center
}

/** Signing out takes this browser off the gateway's push list first (`PushSettings.forget`). */
export function forgetOnWipe(makeHTTP: (gatewayId: string) => GatewayHTTP = gatewayHTTP) {
  GatewayStore.onWipe((gatewayId) => forgetBrowser(gatewayId, makeHTTP(gatewayId)))
  GatewayStore.onWipe((gatewayId) => NotificationPictures.forget(gatewayId))
}

forgetOnWipe()
