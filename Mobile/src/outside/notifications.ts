/**
 * The phone's place for notifications (`Web/src/model/notifications/center.ts` decides what to say):
 * those of iOS, which shows them over the app too, for every chat but the one you're reading. What a
 * notification is answered with goes another way (`answers.ts`, `work.ts`), as it can start the app.
 */
import { Appearance, AppState } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { NotificationCenter } from '@/model/notifications/center'
import { notificationChoices } from '@/model/notifications/choices'
import type { NotificationHome } from '@/model/notifications/home'
import type { PushPlatform } from '@/model/notifications/platform'
import type { NotificationData, NotificationShelf } from '@/model/notifications/shelf'
// Reads the Inbox, for a notification of each result that lands in it.
import '@/model/routines/inbox'
import { safeWords, watch } from '@/model/watch/watch'
import { native, type OwnNote, type ShownNote } from '../../modules/notification-answers'
import { realPush } from '../../modules/notification-answers/push'
import { native as parts } from '../../modules/phone-parts'
import { page } from '../phone/page'
import { push } from '../push/push'
import { permission } from './permission'
import { drawnPicture } from './pictures'

const answers = { authorized: 'granted', denied: 'denied', notDetermined: 'default' } as const

/** No Web Push here: `push/push.ts` signs the phone up. */
const platform: PushPlatform = {
  support: () => 'unsupported',
  permission: () => (permission.state ? answers[permission.state] : 'default'),
  async requestPermission() {
    await permission.ask()
    return platform.permission()
  },
  subscribe: () => Promise.reject(new Error('The iPhone app doesn’t use Web Push.')),
  unsubscribe: async () => undefined,
  deviceName: () => 'iPhone'
}

/** What can be answered on it. */
function answering({ kind, ask }: NotificationData): Pick<OwnNote, 'category' | 'choices'> {
  if (kind === 'message') return { category: 'usualbot.message' }
  if (ask?.kind === 'approval') return { category: ask.allows_once ? 'usualbot.approval' : 'usualbot.approval.deny' }
  if (ask?.kind === 'question') return { category: 'usualbot.question', choices: ask.choices }
  return {}
}

function shelfOf(app: AppModel): NotificationShelf {
  return {
    async show(title, { subtitle, body, tag, silent, data }) {
      const { gateway: gatewayId, chat } = data
      if (!native || !gatewayId || !chat) return
      const gateway = app.gateway(gatewayId)
      const contact = gateway?.contact(chat)
      // Only a message, and only when it shows what was said.
      const bot = data.kind === 'message' && notificationChoices.get('previews') ? (data.sender ? gateway?.contact(data.sender) : contact?.kind === 'agent' ? contact : null) : null
      const picture = gateway && bot ? await drawnPicture(gateway, bot, Appearance.getColorScheme() === 'dark') : null
      try {
        await native.show({
          // One for each message, as Messages has it; iOS groups a chat's.
          tag: data.alertId ?? tag,
          title,
          ...(subtitle ? { subtitle } : {}),
          // The Inbox isn't on iPhone: a result opens its Bot's chat.
          body: data.inbox && !notificationChoices.get('previews') ? 'Open Usual Bot to see the Bot.' : body,
          isSilent: silent,
          gateway: gatewayId,
          chat,
          name: contact?.name ?? title,
          ...answering(data),
          ...(data.prompt ? { prompt: data.prompt } : {}),
          ...(data.kind ? { kind: data.kind } : {}),
          ...(bot && picture ? { sender: bot.name, picture } : {})
        })
        watch('notification.shown', { kind: data.kind, answers: answering(data).category ?? null, picture: picture !== null })
      } catch (error) {
        watch('problem.notification', { kind: data.kind, words: safeWords(error) })
      }
    },

    async shown() {
      return ((await native?.shown?.().catch((): ShownNote[] => [])) ?? []).map(({ tag, gateway, chat, kind, prompt }) => ({
        tag,
        // A pushed one names its request; the app's own is named after it.
        data: { gateway, chat, kind, prompt, alertId: prompt ?? tag },
        close: () => void native!.remove([tag])
      }))
    },

    /** For the notification extension, which counts on from here while the app sleeps. */
    async remember({ badge, names }) {
      await realPush?.keep('badge', String(badge))
      await realPush?.keep('gateways', JSON.stringify(names))
    }
  }
}

const home: NotificationHome = {
  listen({ front, leaving }) {
    const stops = [page.onVisibility(() => !page.isVisible && leaving()), permission.subscribe(front)]
    const active = AppState.addEventListener('change', (state) => state === 'active' && front())
    return () => {
      stops.forEach((stop) => stop())
      active.remove()
    }
  },
  isShowing: () => page.isVisible,
  // iOS shows a banner over the app.
  isInFront: () => false,
  setBadge: (count) => void parts?.setBadge?.(count),
  hears: (gatewayId, chat) => push.hears(gatewayId, chat),
  isPushed: (gatewayId, chat) => push.isPushed(gatewayId, chat)
}

/** Follows the app: what it says, what it takes down, and the number on its icon. */
export function startNotifications(app: AppModel): () => void {
  const center = new NotificationCenter(app, { platform, shelf: shelfOf(app), home })
  center.start()
  const stopReading = tellReading(app)
  if (app.active) void permission.askFirst()
  else void permission.read()
  const stopAsking = app.events.on('activeChanged', (gateway) => gateway && void permission.askFirst())
  return () => {
    center.stop()
    stopReading()
    stopAsking()
  }
}

/** iOS asks before it shows one over the app: not for the chat in front of you. */
function tellReading(app: AppModel): () => void {
  let told = ''
  let stop = () => {}
  const tell = () => {
    const chat = app.active && page.isVisible ? app.active.visibleContactId : null
    const reading = `${app.active?.id}/${chat}`
    if (reading === told) return
    told = reading
    void native?.reading?.(app.active?.id ?? '', chat)
  }
  const follow = (gateway: GatewayModel | null) => {
    stop()
    stop = gateway?.subscribe(tell) ?? (() => {})
    tell()
  }
  follow(app.active)
  const stops = [app.events.on('activeChanged', follow), page.onVisibility(tell)]
  return () => {
    stop()
    stops.forEach((end) => end())
  }
}
