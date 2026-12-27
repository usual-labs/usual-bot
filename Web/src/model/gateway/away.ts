/**
 * Port of HermesKit/Push/UserIdle.swift's reading half, for a page that's still in front with nobody
 * at it: after two minutes without input the chat on screen isn't being read, so its replies count
 * as unread and the gateway hears none open. The first input after it reads the chat, as opening it
 * does. The iPhone has no need of it: it locks itself.
 */
import { idleSeconds } from '@/lib/idle'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { otherPages } from '@/model/gateway/otherPages'
import { awayFromReadingSeconds } from '@/model/notifications/presence'
import { watch } from '@/model/watch/watch'

const lookEveryMs = 5_000
/** Away, the first input should read the chat at once. */
const lookAwayEveryMs = 1_000

/** Follows you leaving and coming back; `isCovered` is the app lock. Returns the way to stop. */
export function watchAway(model: GatewayModel, isCovered: () => boolean = () => false): { look: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  const look = () => {
    if (timer) clearTimeout(timer)
    const away = isCovered() || otherPages.idleSeconds(idleSeconds()) > awayFromReadingSeconds
    if (away !== model.isUserAway) watch(away ? 'user.away' : 'user.back')
    model.setUserAway(away)
    timer = setTimeout(look, away ? lookAwayEveryMs : lookEveryMs)
  }
  look()
  return {
    look,
    stop: () => {
      if (timer) clearTimeout(timer)
      model.setUserAway(false)
    }
  }
}
