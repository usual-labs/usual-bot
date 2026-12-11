/**
 * What floats above a chat's message box besides the box's own parts, in UsualUI/Thread/Composer.swift's
 * order: the connection strip (0), the plan-limit strip (10), the goal bar (20), background tasks
 * (30), side questions (40), then the queue (50). The box owns the strips and the queue; a feature
 * that owns another (goals, side work) registers it here once, when its module loads.
 */
import type { ReactNode } from 'react'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export interface ComposerAccessoryProps {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
}

export interface ComposerAccessory {
  id: string
  /** Its place among the others: 20 the goal bar, 30 background tasks, 40 side questions. */
  order: number
  /** Return `null` when there's nothing to show. Rendered as a component, so it may use hooks. */
  render: (props: ComposerAccessoryProps) => ReactNode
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
