/**
 * Port of HermesKit/Stores/AppModel.swift's `stayConnected` around the roster loop: what the
 * gateway's model does as its link comes up, goes down, or its sign-in ends.
 */
import { errorWords } from '@/gateway/errors'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { readRosterWhileOnline } from '@/model/gateway/roster'

export class LinkFollower {
  private wasOnline = false
  private lastStatus: string | null = null

  constructor(private readonly model: GatewayModel) {}

  linkChanged() {
    const model = this.model
    const link = model.link
    if (!link) return
    const online = link.isOnline
    if (online && !this.wasOnline) this.cameOnline()
    else if (!online && this.wasOnline) this.wentOffline()
    this.wasOnline = online
    const signedOut = link.status === 'signedOut' && this.lastStatus !== 'signedOut'
    this.lastStatus = link.status
    model.notify()
    if (signedOut) model.events.emit('signInEnded', link.problem ?? errorWords.signInRequired)
  }

  private cameOnline() {
    const model = this.model
    const connection = ++model.connection
    // Chats attached to the link before this one would look attached and never open here.
    model.earlyEvents.clear()
    for (const thread of model.threads.values()) thread.detach()
    model.activity.reset()
    model.readSync.reconnected()
    // The chat on screen is what you're waiting for: it doesn't wait for the plugin or the roster, the slowest read.
    model.attachVisibleChat()
    if (model.http) void model.plugin.refresh(model.http)
    void model.store.loadShared()
    void readRosterWhileOnline(model, connection)
    model.events.emit('online', undefined)
  }

  /** Only while this is still the link: chats detach, and the roster loop for it ends. */
  private wentOffline() {
    const model = this.model
    model.connection++
    model.earlyEvents.clear()
    for (const thread of model.threads.values()) thread.detach()
    model.rosterClock.soon()
  }
}
