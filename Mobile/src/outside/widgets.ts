/** Keeps the widgets current while the app runs: who waits on you and who works. Each says itself when that was. */
import { Appearance } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { waitingRows } from '@/model/sidebar/waiting'
import { safeWords, watch } from '@/model/watch/watch'
import { type Glance, type GlanceChat, native } from '../../modules/share-box'
import { page } from '../phone/page'
import { drawnPicture, tintHex } from './pictures'

/** A reply changes the app with every word: one look for all that happens in this long. */
const settleMs = 800

/** It says what a Bot waits for, as a notification would, and holds no words of a chat. */
export function glanceOf(gateway: GatewayModel): Glance {
  const contacts = gateway.orderedContacts
  const rows = waitingRows(gateway, contacts, false)
  const chat = (contact: Contact, status: string, count: number): GlanceChat => ({ id: contact.id, name: contact.name, tint: tintHex(contact), isRoom: contact.kind === 'room', status, count })
  return {
    isSignedIn: true,
    isOnline: gateway.onlineLink !== null,
    waiting: contacts.flatMap((contact) => {
      const own = rows.filter((row) => row.contact.id === contact.id)
      return own.length > 0 ? [chat(contact, own[0]!.title, own.length)] : []
    }),
    working: contacts.filter(({ activity }) => activity === 'working').map((contact) => chat(contact, contact.kind === 'agent' ? `${contact.name} is working` : `Replying in ${contact.name}`, 0))
  }
}

export function followWidgets(app: AppModel) {
  if (!native?.keepGlance) return { settle: async () => {}, stop: () => {} }
  let told = ''
  let timer: ReturnType<typeof setTimeout> | null = null

  const tell = async () => {
    if (timer) clearTimeout(timer)
    timer = null
    const gateway = app.active
    // Between two gateways, or before the saved chats are read: what they show stands.
    if (app.signedIn.length > 0 && !gateway?.contacts.length) return
    const glance: Glance = gateway && app.signedIn.length > 0 ? glanceOf(gateway) : { isSignedIn: false, isOnline: false, waiting: [], working: [] }
    const pictures: Record<string, [string, string]> = {}
    // Every Bot's, so one that joins has its own already.
    for (const bot of gateway?.contacts ?? []) {
      if (bot.kind !== 'agent') continue
      const [light, dark] = await Promise.all([drawnPicture(gateway!, bot), drawnPicture(gateway!, bot, true)])
      if (light && dark) pictures[bot.id] = [light, dark]
    }
    const isDark = Appearance.getColorScheme() === 'dark'
    const now = JSON.stringify([glance, pictures, pictureLooks(gateway), gateway?.id, isDark])
    if (now === told) return
    told = now
    try {
      if (await native!.keepGlance(glance, pictures, gateway?.id ?? '', isDark)) watch('widgets.told', { waiting: glance.waiting.length, working: glance.working.length, online: glance.isOnline })
    } catch (error) {
      watch('problem.widgets', { words: safeWords(error) })
    }
  }
  const later = () => void (timer ??= setTimeout(() => void tell(), settleMs))

  let stop = () => {}
  const follow = (gateway: GatewayModel | null) => {
    stop()
    stop = gateway?.subscribe(later) ?? (() => {})
    later()
  }
  follow(app.active)
  // Left: it may not run again for long.
  const stops = [app.events.on('activeChanged', follow), app.subscribe(later), page.onVisibility(() => !page.isVisible && void tell())]
  return {
    settle: tell,
    stop() {
      if (timer) clearTimeout(timer)
      stop()
      stops.forEach((end) => end())
    }
  }
}

/** A picture drawn again keeps its file's name. */
const pictureLooks = (gateway: GatewayModel | null) => (gateway?.contacts ?? []).map(({ id, tint, picture }) => [id, tint, picture?.revision, gateway!.pictures.url(id)?.length])
