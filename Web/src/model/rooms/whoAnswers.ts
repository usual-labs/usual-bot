/**
 * Port of the words and choices in UsualUI/Room/WhoAnswers.swift (`RoomRouting.title`,
 * `.explanation`, `RoomSettings.whoAnswers`, `LeadChoice`): who answers a room message that names
 * nobody, as New Room, Room Settings and the room's panel say it.
 */
import type { RoomRouting, RoomSettings } from '@/model/rooms/roomSettings'

/** The choice, as New Room and Room Settings list it. */
export function routingTitle(routing: RoomRouting): string {
  if (routing === 'lead') return 'A lead picks'
  if (routing === 'auto') return 'The room picks'
  return 'Everyone answers'
}

/** What the choice does to a message that names nobody. */
export function routingExplanation(routing: RoomRouting): string {
  if (routing === 'everyone') return 'Every Bot answers, unless you @mention one.'
  const rule =
    routing === 'lead'
      ? 'The lead picks who answers, itself included.'
      : 'Hermes picks who answers. If it can’t, everyone does.'
  return `${rule} An @mention still goes straight to that Bot.`
}

/** Who answers in this room, in a line. `lead` is the lead's name. */
export function whoAnswers(settings: RoomSettings, lead: string | null): string {
  if (settings.routing === 'everyone') return 'Everyone answers'
  if (settings.routing === 'auto') return 'The room picks who answers'
  return lead ? `${lead} picks who answers` : 'A lead picks who answers'
}

/** A room member that can lead, by its member ID. */
export interface LeadChoice {
  id: string
  name: string
}

/** The lead to show and save: the chosen one while it's still a member, else the first. */
export function resolvedLead(lead: string | null, members: readonly LeadChoice[]): string | null {
  return members.some((member) => member.id === lead) ? lead : (members[0]?.id ?? null)
}
