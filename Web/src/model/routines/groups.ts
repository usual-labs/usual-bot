/** Every Bot's routines, as the Routines page groups them. */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { RoutineList } from '@/model/routines/RoutineList'

/** One Bot's routines. */
export interface RoutineGroup {
  contact: Contact
  list: RoutineList
}

/** Every Bot's routines, hidden Bots' too: a hidden Bot's routines still run. */
export function routineGroups(model: GatewayModel): RoutineGroup[] {
  const seen = new Set<string>()
  const features = profileFeatures(model)
  return [...model.contacts, ...model.hiddenBots]
    .filter((contact) => contact.kind === 'agent' && !seen.has(contact.id) && seen.add(contact.id))
    .map((contact) => ({ contact, list: features.routines(contact) }))
}

/** How many routines went wrong last time: they failed or didn't start. */
export function wentWrongCount(groups: RoutineGroup[]): number {
  return groups.flatMap((group) => group.list.routines).filter((routine) => routine.lastRunFailed || routine.lastRunBlocked).length
}
