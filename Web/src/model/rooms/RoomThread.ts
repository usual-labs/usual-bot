/**
 * Port of HermesKit/Rooms/RoomThread.swift: what the room list and the sidebar read.
 *
 * One room. Rooms push nothing, so a room is read by polling: `sync()` reads the log after the last
 * event it has, then the room's status. The room view calls it every 2 s while it's on screen, and
 * the gateway model calls it when the room list shows new events (`GatewayModel.refreshRooms`).
 *
 * This is the seam the room port builds on: it fills in the transcript, syncing, sending and the
 * rest, and may change anything private, but keeps every public member below and calls
 * `sidebarChanged` when what the sidebar shows changes.
 */
import type { Link } from '@/gateway/link'
import type { Activity } from '@/model/contact'
import type { AgentAlert, CachedRoom } from '@/model/chat/cachedThread'
import { NewLineKeeper, type NewLine } from '@/model/chat/readState'
import { Observable } from '@/model/observable'
import { roomContactId, type RoomMember, type RoomSummary } from '@/model/rooms/room'

/** What a room gets from its gateway's model. */
export interface RoomContext {
  readonly gatewayId: string
  readonly isDemo: boolean
  /** The socket while the gateway is online, else `null`. */
  link(): Link | null
  /** What the sidebar shows of this room changed: preview, unread count or activity. */
  sidebarChanged(): void
  alert(alert: AgentAlert): void
  alertWithdrawn(id: string): void
}

export type RoomPhase = 'loading' | 'ready' | 'failed'

export interface DemoRoomState {
  preview?: string
  unreadCount?: number
  needsYou?: boolean
  working?: boolean
}

export class RoomThread extends Observable {
  readonly roomId: string
  readonly contactId: string
  name: string
  members: RoomMember[]
  phase: RoomPhase = 'loading'
  failure: string | null = null
  /** Member replies since you last had the room on screen. Rooms have no read time in Hermes, so this is the browser's own. */
  unreadCount = 0
  /** When you last had the room on screen, in ms. */
  lastViewed: number | null = null
  /** Whether any Bot is answering. */
  isBusy = false
  /** The newest message as one line (`RoomThread.preview` on the Mac). The room port works it out from the transcript. */
  protected previewText: string | null = null
  protected newLines = new NewLineKeeper()
  private visible = false
  private demo: DemoRoomState | null = null

  constructor(
    readonly context: RoomContext,
    summary: RoomSummary,
    cached?: CachedRoom
  ) {
    super()
    this.roomId = summary.id
    this.contactId = roomContactId(summary.id)
    this.name = summary.name
    this.members = summary.members
    if (cached) {
      this.lastViewed = cached.lastViewed ?? null
      this.unreadCount = cached.unreadCount
      this.previewText = cached.preview ?? null
    }
  }

  get newLine(): NewLine | null {
    return this.newLines.line
  }

  /** Waiting on you: an approval, or a reply that stopped partway. The room port overrides this. */
  get needsYou(): boolean {
    return this.demo?.needsYou === true
  }

  get activity(): Activity {
    if (this.needsYou) return 'needsYou'
    return this.isBusy || this.demo?.working === true ? 'working' : 'idle'
  }

  /** The newest message, for the sidebar. */
  get preview(): string | null {
    return this.previewText
  }

  /** The last event applied; the room list compares it with the room's newest. The room port overrides this. */
  get cursor(): number {
    return 0
  }

  get isVisible(): boolean {
    return this.visible
  }

  set isVisible(visible: boolean) {
    const was = this.visible
    this.visible = visible
    if (!visible) return
    if (!was) this.newLines.cameOnScreen(this.unreadCount, this.lastViewed)
    this.markViewed()
  }

  /** The room was opened: a NEW line from an earlier visit goes. */
  opened() {
    this.newLines.opened()
    this.changed()
  }

  markViewed() {
    this.lastViewed = Date.now()
    if (this.unreadCount === 0) return
    this.unreadCount = 0
    this.sidebarChanged()
  }

  /** The room list's newest word on this room. */
  update(summary: RoomSummary) {
    if (summary.name === this.name && JSON.stringify(summary.members) === JSON.stringify(this.members)) return
    this.name = summary.name
    this.members = summary.members
    this.changed()
  }

  adoptName(name: string) {
    this.name = name
    this.changed()
  }

  /** Reads new events and the room's status. Safe to call often. The room port fills this in. */
  async sync(): Promise<void> {
    if (this.phase === 'loading') {
      this.phase = 'ready'
      this.changed()
    }
  }

  cacheEntry(): CachedRoom {
    return { lastViewed: this.lastViewed, unreadCount: this.unreadCount, preview: this.previewText }
  }

  dispose(): void {}

  protected sidebarChanged() {
    this.changed()
    this.context.sidebarChanged()
  }

  /** The demo's states, before the room port gives the demo a real transcript. */
  showDemo(state: DemoRoomState) {
    this.demo = { ...this.demo, ...state }
    this.phase = 'ready'
    if (state.preview !== undefined) this.previewText = state.preview
    if (state.unreadCount !== undefined) this.unreadCount = state.unreadCount
    this.sidebarChanged()
  }
}
