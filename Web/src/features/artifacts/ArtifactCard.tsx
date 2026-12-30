/** An artifact's card in a chat or a room: what it's called, how it is now, and a click opens it in the side pane. */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { ContextMenuEntries } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { ArtifactMenu, askToFix } from '@/features/artifacts/artifactActions'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { useShellNavigation } from '@/features/shell/navigation'
import type { ShownCard } from '@/features/thread/transcriptRows'
import { cn } from '@/lib/utils'
import { nameFromId } from '@/model/artifacts/artifact'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { cardOf, ownerIn } from '@/model/artifacts/shown'
import { artifactWords, cardWords, pageWords } from '@/model/artifacts/words'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { artifactIn } from '@/model/pane/tabs'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** The conversation the cards are in. */
interface Place {
  gateway: GatewayModel
  contact: Contact
  room: RoomThread | null
}

const PlaceContext = createContext<Place | null>(null)

/** A conversation, for the cards in it. Elsewhere, such as the ⌥Space panel, artifacts are only named. `room`: when it's one. */
export function ArtifactsIn({ gateway, contact, room = null, children }: { gateway: GatewayModel; contact: Contact; room?: RoomThread | null; children: ReactNode }) {
  const place = useMemo(() => ({ gateway, contact, room }), [gateway, contact, room])
  return <PlaceContext.Provider value={place}>{children}</PlaceContext.Provider>
}

/** The cards of what a turn made. `date`: the message's they're with (ms). */
export function ArtifactCards({ cards, date }: { cards: readonly ShownCard[]; date: number | null }) {
  const place = useContext(PlaceContext)
  if (!place || cards.length === 0) return null
  // By its place in the turn, so one that gets its name stays the same card.
  return cards.map((card, index) => <Card key={index} place={place} profile={profileOf(place.contact)} card={card} date={date} />)
}

/** The same where they aren't part of a message: under one of yours, an exchange with another Bot, or nothing yet. */
export function CardsBelow({ cards, date = null }: { cards: readonly ShownCard[]; date?: number | null }) {
  return (
    <div className="flex flex-col items-start gap-2 pt-3 empty:hidden">
      <ArtifactCards cards={cards} date={date} />
    </div>
  )
}

/** The cards a message's own `::artifact` lines name. `author`: the room member who wrote it. */
export function NamedCards({ text, date, author = null }: { text: string; date: number | null; author?: string | null }) {
  const place = useContext(PlaceContext)
  const ids = shownArtifacts(text)
  if (!place || ids.length === 0) return null
  const profile = author === null ? profileOf(place.contact) : (place.room?.state.anyMember(author)?.profile ?? null)
  if (profile === null) return null
  return [...new Set(ids)].map((id) => <Card key={id} place={place} profile={profile} card={{ id, name: '', icon: null, isBusy: false }} date={date} />)
}

/** `icon` and `name` are what its message said of it, when it did. */
function Card({ place: { gateway, contact }, profile, card, date }: { place: Place; profile: string; card: Omit<ShownCard, 'icon'> & { icon: ShownCard['icon'] | null }; date: number | null }) {
  const { id, isBusy } = card
  const navigation = useShellNavigation()
  const owner = ownerIn(gateway, contact, profile)
  const bot = useModel(artifactsOf(gateway).of(profile))
  const [arrives] = useState(isBusy)
  useEffect(() => bot.watch(), [bot])
  useEffect(() => {
    if (id !== null) bot.want(id, date)
  }, [bot, id, date])

  const shown = cardOf(bot, { id: id ?? '', name: card.name || undefined, icon: card.icon ?? undefined }, { date, owner: owner.name, isRoom: contact.kind === 'room', isBusy })
  if (!shown) return null
  const frame = 'max-w-full w-[300px] rounded-[16px] border'
  if (shown.kind === 'deleted') return <p className={cn(frame, 'm-0 border-dashed border-border px-3.5 py-3 text-[13px] text-secondary-ink')}>{shown.words}</p>

  const artifact = id === null ? null : bot.get(id)
  const Icon = artifactIcon[shown.icon]
  const words = (
    <>
      <span aria-hidden="true" className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] bg-selection text-ink">
        <Icon className="size-[18px]" strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-semibold text-ink">{shown.name}</span>
        <span className="truncate text-[12.5px] text-secondary-ink">{shown.detail}</span>
      </span>
    </>
  )
  const body = cn(frame, 'relative flex items-center gap-[11px] border-border p-2.5 text-left', arrives && 'card-settle')
  if (id === null) {
    return (
      <div role="status" className={body}>
        {words}
        <Busy />
      </div>
    )
  }
  const surface = (
    <div className={body}>
      <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-[11px]">
        {words}
      </span>
      {shown.mark === 'busy' ? <Busy /> : shown.mark === 'opens' && <ChevronRight aria-hidden="true" className="mr-0.5 size-[15px] shrink-0 text-secondary-ink" />}
      {/* Over them, so the grey under the pointer covers the icon's box too, which is that grey already. */}
      <button
        type="button"
        aria-label={`${shown.name}, ${shown.detail}`}
        onClick={() => navigation.openTab(artifactIn(contact, profile, id))}
        className="absolute inset-0 rounded-[15px] outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      {shown.mark === 'broken' && (
        <button
          type="button"
          aria-label={pageWords.askToFix(owner.name)}
          title={pageWords.askToFix(owner.name)}
          onClick={() => askToFix(gateway, contact, owner, navigation, { id, name: shown.name }, bot.brokenBy(id))}
          className="relative shrink-0 rounded-[8px] px-2 py-1 text-[13px] font-medium text-new-line outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {artifactWords.fix}
        </button>
      )}
    </div>
  )
  if (!artifact) return surface
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{surface}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-60 bg-floating shadow-float">
        <ArtifactMenu as={ContextMenuEntries} gateway={gateway} contact={contact} owner={owner} artifact={artifact} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

function Busy() {
  return <LoaderCircle aria-hidden="true" className="mr-0.5 size-[15px] shrink-0 animate-spin text-secondary-ink" />
}

/** Where only words show: the artifacts a message's own lines name. */
export const namedInWords = (text: string) => [...new Set(shownArtifacts(text))].map((id) => cardWords.named(nameFromId(id)))
