/**
 * Port of HermesKit/Rooms/RoomThread+Settings.swift: a room's purpose, notes and who answers, and
 * carrying on a discussion paused at its cap. `RoomThread` builds on it.
 */
import { describeError } from '@/gateway/errors'
import { field } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { Observable } from '@/model/observable'
import type { RoomContext } from '@/model/rooms/roomContext'
import { type PausedDiscussion, parseRoomSettings, type RoomRouting, type RoomSettings, sameSettings, settingsParams } from '@/model/rooms/roomSettings'
import type { RoomState } from '@/model/rooms/roomState'
import { readRoomSettings } from '@/model/rooms/roomStatus'

export abstract class RoomThreadSettings extends Observable {
  abstract readonly roomId: string
  abstract readonly context: RoomContext
  abstract state: RoomState
  abstract update(): void
  abstract addNotice(text: string): void
  abstract sync(): Promise<void>

  /** The room's purpose, notes and who answers; `null` where the gateway's Hermes has none (before 0.23). */
  settings: RoomSettings | null = null
  /** The ways of choosing who answers that the gateway takes; empty where it has none. */
  routingModes: RoomRouting[] = []
  /** How many times one discussion can carry on past its cap; `null` where the gateway can't. */
  maxContinues: number | null = null
  /** Pauses you answered here: carried on, or left alone until the page next loads. */
  private answeredPauses = new Set<string>()

  /** `groups.state`'s `context`, and the routing the room service takes (`readRoomSettings`). */
  readSettings(result: unknown) {
    const read = readRoomSettings(result)
    this.settings = read.settings
    this.routingModes = read.routingModes
    this.maxContinues = read.maxContinues
  }

  /** The lead's member ID, while the lead picks who answers. */
  get leadId(): string | null {
    return this.settings?.routing === 'lead' ? this.settings.leadId : null
  }

  /** Saves the room's settings for everyone in it. Members see them from the next message. */
  async save(changed: RoomSettings, link: Link) {
    const result = await link.request('groups.context', settingsParams(changed, this.roomId, this.routingModes.length > 0))
    const context = field(result, 'context')
    this.settings = context === undefined ? changed : parseRoomSettings(context)
    this.update()
  }

  /** The same with no gateway, for the demo. */
  adopt(changed: RoomSettings) {
    if (sameSettings(changed, this.settings)) return
    this.settings = changed
    this.update()
  }

  /** The discussion paused at its cap, while it can still carry on. */
  get pause(): PausedDiscussion | null {
    const pause = this.state.pause
    if (!pause || this.maxContinues === null || pause.grant > this.maxContinues || this.answeredPauses.has(pause.id)) return null
    return pause
  }

  /** How many more times `pause` can carry on, this one included. */
  continuesLeft(pause: PausedDiscussion): number {
    return Math.max((this.maxContinues ?? 0) - pause.grant + 1, 0)
  }

  /** Lets the Bots carry on a discussion the gateway paused at its cap, for one more budget. */
  carryOn(pause: PausedDiscussion) {
    const link = this.context.link()
    if (!link) return
    this.answeredPauses.add(pause.id)
    this.update()
    void link
      .request('groups.continue', { room_id: this.roomId, discussion_event_id: pause.discussionId })
      .catch((error) => {
        this.answeredPauses.delete(pause.id)
        this.addNotice(`The discussion didn’t carry on: ${describeError(error)}`)
      })
      .then(() => this.sync())
  }

  /** Leaves a paused discussion where it stopped. Nothing is told to the gateway: the offer only goes from this browser, until the page next loads. */
  leavePaused(pause: PausedDiscussion) {
    this.answeredPauses.add(pause.id)
    this.update()
  }
}
