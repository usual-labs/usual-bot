/** An artifact open on screen, for both apps: the Mac's tab and the iPhone's full screen each draw it their own way. */
import { useEffect, useMemo } from 'react'
import { nameFromId } from '@/model/artifacts/artifact'
import { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { ownerIn } from '@/model/artifacts/shown'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** `profile`: a room member's, whose it is. `open`: opens a link you press in the page, and stays the same function. */
export function useArtifactPage(gateway: GatewayModel, contact: Contact, profile: string | undefined, id: string, open: (url: string) => void) {
  const owner = ownerIn(gateway, contact, profile)
  const bot = artifactsOf(gateway).of(owner.profile)
  // A room's member has no chat here for the page to write to.
  const { isChats } = owner
  const chat = contact.id
  const page = useModel(useMemo(() => new ArtifactPage(bot, id, { send: isChats ? (prompt) => gateway.thread(chat).sendFromWidget(prompt) : null, open }), [bot, id, isChats, gateway, chat, open]))
  useEffect(() => page.start(), [page])
  return { owner, bot, page, name: page.artifact?.name ?? bot.deleted.get(id) ?? nameFromId(id) }
}
