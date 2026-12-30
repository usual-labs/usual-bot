/** What opens the app at a place in it: a link, a tapped notification, a quick action, and what the shared logic asks to show. */
import { AppState, Linking } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { gatewaySetup, gatewaySetups, SetupProblem } from '@/model/setup/gatewaySetup'
import { watch } from '@/model/watch/watch'
import { native as notifications } from '../modules/notification-answers'
import { native as parts } from '../modules/phone-parts'
import { sayProblem } from './kit/dialogs'
import { type AppLink, linkTag, readLink } from './linkText'
import { openNewMessage } from './list/NewMessage'
import { openWaiting } from './list/Waiting'
import { openChat, openChatNext, whenChatsAreUp } from './navigation'
import { takeShared } from './shared'

type ChatLink = Extract<AppLink, { kind: 'chat' }>

export async function openLink(app: AppModel, link: string) {
  const asked = readLink(link)
  watch('link.opened', { kind: asked?.kind ?? 'unknown', message: asked?.kind === 'chat' && asked.message !== null })
  if (!asked) return
  if (asked.kind === 'share') return takeShared(app)
  if (asked.kind === 'setup') return offerSetup(app, asked.address, asked.name)
  if (asked.kind === 'chat') return openChatLink(app, asked)
  whenChatsAreUp(() => app.active && (asked.kind === 'new' ? openNewMessage : openWaiting)(app.active))
}

function offerSetup(app: AppModel, address: string, name: string | null) {
  try {
    gatewaySetups(app).show(gatewaySetup(address, name))
  } catch (error) {
    if (error instanceof SetupProblem) sayProblem('Can’t Use This Link', error.message)
    else throw error
  }
}

const lists = (gateway: GatewayModel | null, chat: string) => gateway?.contact(chat) != null || gateway?.hiddenBots.some((bot) => bot.id === chat) === true

async function openChatLink(app: AppModel, { chat: linked, text, gateway: wanted, message, name }: ChatLink) {
  const here = app.active
  let isElsewhere = false
  if (wanted && here && wanted !== here.id && wanted !== (await linkTag(here.summary.address))) {
    const tags = await Promise.all(app.signedIn.map(async (gateway) => ({ id: gateway.id, tag: await linkTag(gateway.address) })))
    const other = tags.find(({ id, tag }) => id !== here.id && (id === wanted || tag === wanted))
    if (other) {
      isElsewhere = true
      app.switchTo(other.id)
      // One gateway reached at another address reads as another: its chat is tried here when there's no other to mean.
    } else if (app.signedIn.length > 1 && !lists(here, linked)) return sayProblem('Can’t Open This Link', 'It’s for a gateway that isn’t added on this iPhone.')
  }
  const gateway = app.active
  if (!gateway) return
  // A side chat has no page on the iPhone, so its Bot's chat opens.
  const chat = gateway.sideChats.ownerOf(linked)
  if (text && !gateway.drafts.text(chat).includes(text)) gateway.drafts.append(chat, text)
  ;(isElsewhere ? openChatNext : openChat)(chat, gateway.contact(chat)?.name ?? name ?? '', undefined, message ?? undefined)
}

/** A chat of a gateway you're signed in to, whichever is on screen. */
export function openChatOf(app: AppModel, gatewayId: string, chat: string, name: string) {
  if (app.active?.id === gatewayId) return openChat(chat, name)
  openChatNext(chat, name)
  app.switchTo(gatewayId)
}

/** The shared logic asks for a chat: a message drafted for the main Bot, a Bot just made. */
export function followChatRequests(app: AppModel): () => void {
  let gateway: GatewayModel | null = null
  let stop = () => {}
  const look = () => {
    const chat = gateway?.requestedContactId ? gateway.takeRequest() : null
    if (chat) openChat(chat, gateway!.contact(chat)?.name ?? '')
  }
  const follow = () => {
    if (app.active === gateway) return
    stop()
    gateway = app.active
    stop = gateway?.subscribe(look) ?? (() => {})
    look()
  }
  const leave = app.subscribe(follow)
  follow()
  return () => {
    leave()
    stop()
  }
}

export function hearLinks(app: AppModel): () => void {
  const tapped = async () => {
    const chat = await notifications?.takeTapped?.()
    if (!chat) return
    watch('notification.tapped', { here: chat.gateway === app.active?.id })
    await openChatLink(app, { kind: 'chat', chat: chat.chat, text: null, gateway: chat.gateway, message: null, name: chat.name })
  }
  const picked = async () => {
    const link = await parts?.takeQuickAction?.()
    if (link) await openLink(app, link)
  }
  void picked()
  void Linking.getInitialURL().then((link) => (link ? openLink(app, link) : undefined))
  void tapped()
  void takeShared(app)
  const listeners = [
    ...(notifications ? [notifications.addListener('onTap', () => void tapped())] : []),
    ...(parts ? [parts.addListener('onQuickAction', () => void picked()), parts.addListener('onPutBack', ({ points }) => watch('page.put_back', { points: Math.round(points) }))] : []),
    Linking.addEventListener('url', ({ url }) => void openLink(app, url)),
    AppState.addEventListener('change', (state) => state === 'active' && void takeShared(app))
  ]
  return () => listeners.forEach((listener) => listener.remove())
}
