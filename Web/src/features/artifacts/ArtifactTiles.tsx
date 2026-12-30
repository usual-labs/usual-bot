/** The artifacts at the top of a Space, pinned ones first: a Bot's own, or in a room the ones its members showed there. */
import { useState } from 'react'
import { ContextMenuEntries } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { ArtifactMenu } from '@/features/artifacts/artifactActions'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { useTilePicture } from '@/features/artifacts/tilePictures'
import { useArtifactsOf } from '@/features/artifacts/useArtifactsOf'
import { useShellNavigation } from '@/features/shell/navigation'
import type { Artifact } from '@/model/artifacts/artifact'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { type ArtifactOwner, ownerIn, roomArtifacts } from '@/model/artifacts/shown'
import { artifactWords, tileWords } from '@/model/artifacts/words'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { artifactIn } from '@/model/pane/tabs'

export interface SpaceArtifact {
  owner: ArtifactOwner
  artifact: Artifact
}

export function useSpaceArtifacts(gateway: GatewayModel, contact: Contact): SpaceArtifact[] {
  const room = gateway.room(contact.id)
  const named = room ? roomArtifacts(room.state.items, (member) => room.state.anyMember(member)?.profile ?? null) : null
  const profiles = named ? named.map(({ profile }) => profile) : contact.kind === 'agent' ? [profileOf(contact)] : []
  const all = () => (named ? named.flatMap(({ profile, id }) => artifactsOf(gateway).of(profile).get(id) ?? []) : profiles.flatMap((profile) => artifactsOf(gateway).of(profile).list))
  useArtifactsOf(gateway, profiles, () => all().map(({ id, name, icon, updatedAt, isPinned }) => [id, name, icon, updatedAt, isPinned].join('\t')).join('\n'), true)
  if (!named) return all().map((artifact) => ({ owner: ownerIn(gateway, contact), artifact }))
  return named.flatMap(({ profile, id }) => {
    const artifact = artifactsOf(gateway).of(profile).get(id)
    return artifact ? [{ owner: ownerIn(gateway, contact, profile), artifact }] : []
  })
}

/** Two rows of them, until you ask for the rest. */
const first = 4

export function ArtifactTiles({ gateway, contact, artifacts }: { gateway: GatewayModel; contact: Contact; artifacts: readonly SpaceArtifact[] }) {
  const [showsAll, setShowsAll] = useState(false)
  if (artifacts.length === 0) return null
  const shown = showsAll ? artifacts : artifacts.slice(0, first)
  return (
    <div className="flex flex-col items-start gap-2">
      <ul aria-label={artifactWords.all} className="m-0 grid w-full list-none grid-cols-2 gap-2.5 p-0">
        {shown.map(({ owner, artifact }) => (
          <li key={`${owner.profile}/${artifact.id}`} className="min-w-0">
            <Tile gateway={gateway} contact={contact} owner={owner} artifact={artifact} />
          </li>
        ))}
      </ul>
      {artifacts.length > first && (
        <button type="button" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)} className="-mx-1.5 rounded-[8px] px-1.5 py-0.5 text-[12.5px] font-medium text-secondary-ink outline-none hover-fill hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {showsAll ? artifactWords.showFewer : `Show All ${artifacts.length}`}
        </button>
      )}
    </div>
  )
}

function Tile({ gateway, contact, owner, artifact }: { gateway: GatewayModel; contact: Contact; owner: ArtifactOwner; artifact: Artifact }) {
  const navigation = useShellNavigation()
  const Icon = artifactIcon[artifact.icon]
  const picture = useTilePicture(artifactsOf(gateway).of(owner.profile).copyKey(artifact.id))
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          onClick={() => navigation.openTab(artifactIn(contact, owner.profile, artifact.id))}
          className="flex w-full flex-col overflow-hidden rounded-[14px] border border-border text-left outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span aria-hidden="true" className="flex h-[92px] w-full items-center justify-center overflow-hidden border-b border-border bg-bubble text-secondary-ink">
            {picture ? <img src={picture} alt="" draggable={false} className="size-full object-cover object-left-top" /> : <Icon className="size-7" strokeWidth={1.5} />}
          </span>
          <span className="flex w-full flex-col px-3 pt-[9px] pb-[11px]">
            <span className="truncate text-[14px] font-semibold text-ink">{artifact.name}</span>
            <span className="truncate text-[12.5px] text-secondary-ink">{tileWords(artifact, owner.isChats ? null : owner.name)}</span>
          </span>
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-60 bg-floating shadow-float">
        <ArtifactMenu as={ContextMenuEntries} gateway={gateway} contact={contact} owner={owner} artifact={artifact} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
