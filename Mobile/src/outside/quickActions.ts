/** Touch and hold the app's icon: what waits on you, a new message, and the Bots you last wrote with. */
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { native, type QuickAction } from '../../modules/phone-parts'
import { chatLinkText, scheme } from '../linkText'
import { page } from '../phone/page'

/** iOS shows four. */
const most = 4

export function quickActionsFor(gateway: GatewayModel): QuickAction[] {
  const chats = gateway.orderedContacts
  const waiting = chats.filter(({ activity }) => activity === 'needsYou')
  const actions: QuickAction[] = []
  if (waiting.length > 0) actions.push({ id: 'waiting', title: 'Waiting on You', detail: waiting.length === 1 ? waiting[0]!.name : `${waiting.length} chats`, symbol: 'exclamationmark.bubble', link: `${scheme}://waiting` })
  actions.push({ id: 'new', title: 'New Message', symbol: 'square.and.pencil', link: `${scheme}://new` })
  const latest = chats.filter(({ kind }) => kind === 'agent').sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
  return [...actions, ...latest.slice(0, most - actions.length).map(({ id, name }): QuickAction => ({ id: `chat ${id}`, title: name, symbol: 'bubble.left', link: chatLinkText(id, { gateway: gateway.id }) }))]
}

/** Nobody sees them while the app is in front: once it knows its chats, and each time you leave it. */
export function followQuickActions(app: AppModel) {
  const refresh = async () => {
    const gateway = app.active
    if (app.signedIn.length === 0) await native?.setQuickActions?.([])
    else if (gateway && gateway.contacts.length > 0) await native?.setQuickActions?.(quickActionsFor(gateway))
  }
  let isKnown = false
  const look = () => {
    const knows = app.signedIn.length === 0 || (app.active?.contacts.length ?? 0) > 0
    if (knows && !isKnown) void refresh()
    isKnown = knows
  }
  let stop = () => {}
  const follow = (gateway: GatewayModel | null) => {
    stop()
    isKnown = false
    stop = gateway?.subscribe(look) ?? (() => {})
    look()
  }
  follow(app.active)
  const stops = [app.events.on('activeChanged', follow), app.subscribe(look), page.onVisibility(() => !page.isVisible && void refresh())]
  return {
    settle: refresh,
    stop() {
      stop()
      stops.forEach((end) => end())
    }
  }
}
