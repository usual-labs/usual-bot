/**
 * What both apps offer on an artifact besides using it: its menu, and asking its Bot about it. Each app does some
 * of it its own way (`ArtifactDoes`), and what it leaves out isn't offered.
 */
import { AppWindowMac, BellRing, Globe, MessageSquare, PanelRight, Pin, PinOff, Trash2, Wrench } from 'lucide-react'
import { type MenuEntry, separator } from '@/components/menu'
import { composerState } from '@/features/composer/composerState'
import type { Artifact, PageFailure } from '@/model/artifacts/artifact'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { type ArtifactOwner, mentionIn, siteSwitches, wakeSwitch } from '@/model/artifacts/shown'
import type { ArtifactChoice } from '@/model/artifacts/source'
import { artifactWords, changeRequest, fixRequest, pageWords } from '@/model/artifacts/words'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** The chat or room it's in, and whose it is. */
export interface ArtifactPlace {
  gateway: GatewayModel
  contact: Contact
  owner: ArtifactOwner
}

/** Says what didn't work, and why. */
export type Failed = (title: string, error: unknown) => void

export interface ArtifactDoes {
  open?: () => void
  openInWindow?: () => void
  /** Goes to its card. */
  showInChat?: () => void
  pin?: () => void
  /** You're to finish `words` and send them. */
  draft: (words: string) => void
  askDelete: () => void
  failed: Failed
}

/** Pin, Wake or a site: shown at once, and put back with why when the gateway refuses. */
export function choose(bot: BotArtifacts, artifact: Artifact, choice: ArtifactChoice, failed: Failed) {
  void bot.choose(artifact.id, choice).catch((error: unknown) => failed(`Couldn’t change ${artifact.name}`, error))
}

/** Puts `words` in the chat's message box, for you to finish and send. */
export function putInBox(gateway: GatewayModel, contact: Contact, words: string) {
  const box = composerState(gateway.id, contact.id)
  box.stopEditing()
  gateway.drafts.append(contact.id, words)
  box.requestFocus()
}

/** Sends the Bot what went wrong as your message, which its chat shows. In a room, which has other Bots too, it's for you to send. */
export function askToFix({ gateway, contact, owner }: ArtifactPlace, artifact: Pick<Artifact, 'id' | 'name'>, failure: PageFailure | null, draft: ArtifactDoes['draft']) {
  const words = fixRequest(artifact, failure)
  if (!owner.isChats) return draft(mentionIn(gateway, contact, owner.profile) + words)
  artifactsOf(gateway).of(owner.profile).askedToFix(artifact.id)
  gateway.thread(contact.id).send(words)
}

export const pinEntry = (artifact: Artifact, pin: () => void): MenuEntry => ({ kind: 'item', label: artifact.isPinned ? artifactWords.unpin : artifactWords.pin, icon: artifact.isPinned ? PinOff : Pin, onSelect: pin })

/** `offersWake`: Settings › Labs has it on. */
export function artifactEntries({ gateway, contact, owner }: ArtifactPlace, artifact: Artifact, offersWake: boolean, does: ArtifactDoes): MenuEntry[] {
  const bot = artifactsOf(gateway).of(owner.profile)
  const wake = wakeSwitch(bot, artifact, owner.name, offersWake)
  const sites = siteSwitches(artifact)
  const listed = (isOn: boolean) =>
    sites.filter((site) => site.isOn === isOn).map(({ label, choice }): MenuEntry => ({ kind: 'item', label, icon: Globe, does: isOn ? artifactWords.remove : artifactWords.allow, onSelect: () => choose(bot, artifact, choice, does.failed) }))
  const [allowed, refused] = [listed(true), listed(false)]
  const entries: MenuEntry[] = []
  if (does.open) entries.push({ kind: 'item', label: artifactWords.open, icon: PanelRight, onSelect: does.open })
  if (does.openInWindow) entries.push({ kind: 'item', label: artifactWords.openInWindow, icon: AppWindowMac, onSelect: does.openInWindow })
  if (does.showInChat) entries.push({ kind: 'item', label: artifactWords.showInChat, icon: MessageSquare, onSelect: does.showInChat })
  if (does.pin) entries.push(pinEntry(artifact, does.pin))
  entries.push({ kind: 'item', label: pageWords.askToChange(owner.name), icon: Wrench, onSelect: () => does.draft(mentionIn(gateway, contact, owner.profile) + changeRequest(artifact)) }, separator)
  if (wake) entries.push({ kind: 'item', label: wake.label, icon: BellRing, detail: wake.detail, checked: wake.isOn, onSelect: () => choose(bot, artifact, wake.choice, does.failed) }, separator)
  if (allowed.length > 0) entries.push({ kind: 'note', label: artifactWords.sites }, ...allowed)
  if (refused.length > 0) entries.push({ kind: 'note', label: artifactWords.notSites }, ...refused)
  entries.push(separator, { kind: 'item', label: artifactWords.deleteOne, icon: Trash2, destructive: true, onSelect: does.askDelete })
  return entries
}
