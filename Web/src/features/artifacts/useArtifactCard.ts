/** What an artifact's card is of and says, kept up with what the artifact is now, for both apps. Each draws it its own way. */
import { useEffect } from 'react'
import type { ShownCard } from '@/features/thread/transcriptRows'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { cardOf, ownerIn } from '@/model/artifacts/shown'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** The conversation a card is in. `room`: when it's one. */
export interface CardPlace {
  gateway: GatewayModel
  contact: Contact
  room: RoomThread | null
}

/** A card, by what its message said of it. One only an `::artifact` line names comes with no name or icon. */
export type CardOf = Omit<ShownCard, 'icon'> & { icon: ShownCard['icon'] | null }

/** The cards a message's own `::artifact` lines name, and whose they are. `author`: the room member who wrote it. */
export function namedCards({ contact, room }: CardPlace, text: string, author: string | null): { profile: string; cards: CardOf[] } | null {
  const ids = shownArtifacts(text)
  const profile = ids.length === 0 ? null : author === null ? profileOf(contact) : (room?.state.anyMember(author)?.profile ?? null)
  return profile === null ? null : { profile, cards: [...new Set(ids)].map((id) => ({ id, name: '', icon: null, isBusy: false })) }
}

/** `shown` is `null` for one its Bot never made. `date`: the message's the card is with (ms). */
export function useArtifactCard({ gateway, contact }: CardPlace, profile: string, { id, name, icon, isBusy }: CardOf, date: number | null) {
  const owner = ownerIn(gateway, contact, profile)
  const bot = useModel(artifactsOf(gateway).of(profile))
  useEffect(() => bot.watch(), [bot])
  useEffect(() => {
    if (id !== null) bot.want(id, date)
  }, [bot, id, date])
  const shown = cardOf(bot, { id: id ?? '', name: name || undefined, icon: icon ?? undefined }, { date, owner: owner.name, isRoom: contact.kind === 'room', isBusy })
  return { owner, bot, shown, artifact: id === null ? null : bot.get(id) }
}
