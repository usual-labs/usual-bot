/**
 * What floats above a chat's message box besides the box's own parts. The box owns the strips and
 * the queue; a feature that owns another (goals, side work) registers it here once, when its module
 * loads. Where each goes is `ComposerBars`'s table, by `kind`: stacked in a wide window, one strip
 * with "+N" on a phone. Give `shows`, so the strip counts only the bars that are there: one that
 * renders nothing still takes the strip's first place on a phone, with the rest behind "+N".
 */
import type { ReactNode } from 'react'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export interface ComposerAccessoryProps {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
  /** Asked for by name, so it starts opened (the goal, from the status capsule). */
  opened?: boolean
}

export interface ComposerAccessory {
  /** Its kind in `ComposerBars`'s table (`goal`, `processes`, `allowed`…), unless `kind` says otherwise. */
  id: string
  /** Its place among bars `ComposerBars` doesn't know, which go after the rest. */
  order: number
  /** Whether it shows now. Without it the bar counts as shown, and an empty strip slot shows on a phone. */
  shows?: (props: ComposerAccessoryProps) => boolean
  /** Its kind now, when that moves it: a side question waiting to be read ranks higher on a phone. */
  kind?: (props: ComposerAccessoryProps) => string
  /** Return `null` when there's nothing to show. Rendered as a component, so it may use hooks. */
  render: (props: ComposerAccessoryProps) => ReactNode
  /**
   * Rendered whether the bar shows or not, outside the bars: for what `shows` depends on that only a
   * view learns, such as whether the Bot's computer has a still to show.
   */
  watch?: (props: ComposerAccessoryProps) => ReactNode
}

const accessories: ComposerAccessory[] = []

export function registerAboveComposer(accessory: ComposerAccessory) {
  if (accessories.some((item) => item.id === accessory.id)) return
  accessories.push(accessory)
  accessories.sort((lhs, rhs) => lhs.order - rhs.order)
}

export function composerAccessories(): readonly ComposerAccessory[] {
  return accessories
}
