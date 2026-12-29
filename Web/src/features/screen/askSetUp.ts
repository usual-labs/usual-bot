import { composerState } from '@/features/composer/composerState'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type BotMachine, draftSetUp } from '@/model/screen/setUpAsk'

/** Puts the question about `machine` in the Bot's box, ready to send. */
export function askSetUp(gateway: GatewayModel, contact: Contact, machine: BotMachine) {
  const box = composerState(gateway.id, contact.id)
  box.stopEditing()
  draftSetUp(gateway, contact, machine)
  box.requestFocus()
}
