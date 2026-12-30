/**
 * The app is on screen again, its chat with it, often from a notification about a reply that isn't
 * here yet. iOS freezes an app with its socket open: what came meanwhile is told only now, or never
 * if the socket died, which takes a while to show. So until the gateway answers a ping, what comes is
 * what you missed, not what you watch arrive.
 */
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export class ComeBack {
  private asked: Promise<boolean> | null = null

  get isCatchingUp(): boolean {
    return this.asked !== null
  }

  now(model: GatewayModel) {
    const id = model.visibleContactId
    const room = id === null ? undefined : model.rooms.get(id)
    const thread = id === null ? undefined : model.threads.get(id)
    if (thread?.isVisible) thread.cameBack()
    if (room?.isVisible) {
      room.cameBack()
      void room.sync()
    }
    const asked = model.onlineLink?.probe?.()
    if (!asked) return
    this.asked = asked
    void asked.then((isAlive) => {
      if (this.asked !== asked) return
      this.asked = null
      // Not alive, the load on the next link settles it.
      const shown = isAlive && model.visibleContactId !== null ? model.threads.get(model.visibleContactId) : undefined
      if (!shown?.isAttached) return
      shown.placeLineAfterLoad('resume')
      shown.update()
    })
  }
}
