/** What you can do with an artifact besides using it: its menu, asking its Bot about it, and deleting it. */
import { AppWindowMac, BellRing, Globe, MessageSquare, PanelRight, Pin, PinOff, Trash2, Wrench } from 'lucide-react'
import type { ComponentType } from 'react'
import { toast } from 'sonner'
import { type MenuEntry, separator } from '@/components/menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { composerState } from '@/features/composer/composerState'
import { type ShellNavigation, tabPath, useShellNavigation } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { useShell } from '@/features/shell/ShellContext'
import { describeError } from '@/gateway/errors'
import { isOwnWindow, ownWindowKind } from '@/lib/ownWindow'
import type { Artifact, PageFailure } from '@/model/artifacts/artifact'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { type ArtifactOwner, mentionIn, siteSwitches, wakeSwitch } from '@/model/artifacts/shown'
import type { ArtifactChoice } from '@/model/artifacts/source'
import { artifactWords, changeRequest, fixRequest, pageWords } from '@/model/artifacts/words'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { closeArtifact, panesOf } from '@/model/pane/panes'
import { artifactIn, tabKey } from '@/model/pane/tabs'
import { useLabs } from '@/model/settings/labs'

const failed = (title: string) => (error: unknown) => void toast.error(title, { description: describeError(error) })

/** Whose side pane a chat's tabs are in: a side chat's are in its Bot's. */
const paneOf = (gateway: GatewayModel, contact: Contact) => gateway.sideChats.ownerOf(contact.id)

/** Pin, Wake or a site: shown at once, and put back with why when the gateway refuses. */
export function choose(bot: BotArtifacts, artifact: Artifact, choice: ArtifactChoice) {
  void bot.choose(artifact.id, choice).catch(failed(`Couldn’t change ${artifact.name}`))
}

/** Its tab comes right after Space, and stays when you close the others. */
export function pin(gateway: GatewayModel, contact: Contact, bot: BotArtifacts, artifact: Artifact) {
  choose(bot, artifact, { pinned: !artifact.isPinned })
  if (!artifact.isPinned && !isOwnWindow()) panesOf(gateway).move(paneOf(gateway, contact), tabKey(artifactIn(contact, bot.profile, artifact.id)), 0)
}

export const pinEntry = (gateway: GatewayModel, contact: Contact, bot: BotArtifacts, artifact: Artifact): MenuEntry => ({
  kind: 'item',
  label: artifact.isPinned ? artifactWords.unpin : artifactWords.pin,
  icon: artifact.isPinned ? PinOff : Pin,
  onSelect: () => pin(gateway, contact, bot, artifact)
})

/** Puts `words` in the chat's message box, for you to finish and send. */
function draft(gateway: GatewayModel, contact: Contact, navigation: ShellNavigation, words: string) {
  const box = composerState(gateway.id, contact.id)
  box.stopEditing()
  gateway.drafts.append(contact.id, words)
  box.requestFocus()
  if (ownWindowKind() !== 'tab') return
  // The message box is in the main window, which reads what this one saved.
  gateway.drafts.save()
  navigation.openContact(contact.id)
}

/** Sends the Bot what went wrong as your message, which its chat shows. In a room, which has other Bots too, it waits in the message box. */
export function askToFix(gateway: GatewayModel, contact: Contact, owner: ArtifactOwner, navigation: ShellNavigation, artifact: Pick<Artifact, 'id' | 'name'>, failure: PageFailure | null) {
  const words = fixRequest(artifact, failure)
  if (!owner.isChats) return draft(gateway, contact, navigation, mentionIn(gateway, contact, owner.profile) + words)
  artifactsOf(gateway).of(owner.profile).askedToFix(artifact.id)
  gateway.thread(contact.id).send(words)
}

/** The newest message in the loaded chat that has its card. */
function cardItem(gateway: GatewayModel, contact: Contact, id: string): number | null {
  const items = contact.kind === 'agent' ? gateway.existingThread(contact.id)?.state.all : gateway.room(contact.id)?.state.items
  const found = items?.findLastIndex(({ content }) => (content.kind === 'artifact' ? content.id === id : (content.kind === 'assistant' || content.kind === 'member') && shownArtifacts(content.text).includes(id))) ?? -1
  // The card of what a turn made is drawn with the message before it.
  return found < 0 ? null : (items!.slice(0, found + 1).findLast(({ content }) => content.kind !== 'artifact' && content.kind !== 'activity')?.id ?? null)
}

export interface ArtifactMenuProps {
  gateway: GatewayModel
  contact: Contact
  owner: ArtifactOwner
  artifact: Artifact
  /** The menu is over its page, where it's open already. */
  inTab?: boolean
  /** Which kind of menu it's in: `ContextMenuEntries` or `DropdownMenuEntries`. */
  as: ComponentType<{ entries: MenuEntry[] }>
}

export function ArtifactMenu({ gateway, contact, owner, artifact, inTab = false, as: Entries }: ArtifactMenuProps) {
  const navigation = useShellNavigation()
  const shell = useShell()
  const { artifactWakes } = useLabs()
  const bot = artifactsOf(gateway).of(owner.profile)
  const tab = artifactIn(contact, owner.profile, artifact.id)
  // A window of its own has no chat beside it.
  const item = inTab && !isOwnWindow() ? cardItem(gateway, contact, artifact.id) : null
  const wake = wakeSwitch(bot, artifact, owner.name, artifactWakes)
  const sites = siteSwitches(artifact)
  const listed = (isOn: boolean) =>
    sites.filter((site) => site.isOn === isOn).map(({ label, choice }): MenuEntry => ({ kind: 'item', label, icon: Globe, does: isOn ? artifactWords.remove : artifactWords.allow, onSelect: () => choose(bot, artifact, choice) }))
  const [allowed, refused] = [listed(true), listed(false)]
  const entries: MenuEntry[] = []
  if (!inTab) entries.push({ kind: 'item', label: artifactWords.open, icon: PanelRight, onSelect: () => navigation.openTab(tab) })
  if (!inTab || !isOwnWindow()) entries.push({ kind: 'item', label: artifactWords.openInWindow, icon: AppWindowMac, onSelect: () => openInOwnWindow(tabPath(gateway.id, paneOf(gateway, contact), tab)) })
  if (item !== null) entries.push({ kind: 'item', label: artifactWords.showInChat, icon: MessageSquare, onSelect: () => navigation.openContact(contact.id, { messageId: item }) })
  // Its tab has a button for it.
  if (!inTab && owner.isChats) entries.push(pinEntry(gateway, contact, bot, artifact))
  entries.push({ kind: 'item', label: pageWords.askToChange(owner.name), icon: Wrench, onSelect: () => draft(gateway, contact, navigation, mentionIn(gateway, contact, owner.profile) + changeRequest(artifact)) }, separator)
  if (wake) entries.push({ kind: 'item', label: wake.label, icon: BellRing, detail: wake.detail, checked: wake.isOn, onSelect: () => choose(bot, artifact, wake.choice) }, separator)
  if (allowed.length > 0) entries.push({ kind: 'note', label: artifactWords.sites }, ...allowed)
  if (refused.length > 0) entries.push({ kind: 'note', label: artifactWords.notSites }, ...refused)
  entries.push(separator, { kind: 'item', label: artifactWords.deleteOne, icon: Trash2, destructive: true, onSelect: () => shell.showDialog((close) => <DeleteArtifact gateway={gateway} bot={bot} artifact={artifact} close={close} />) })
  return <Entries entries={entries} />
}

function DeleteArtifact({ gateway, bot, artifact, close }: { gateway: GatewayModel; bot: BotArtifacts; artifact: Artifact; close: () => void }) {
  // The panes are the main window's: a window of its own says the artifact is gone.
  const remove = () => void bot.remove(artifact.id).then(() => !isOwnWindow() && closeArtifact(gateway, bot.profile, artifact.id), failed(`Couldn’t delete ${artifact.name}`))
  return (
    <AlertDialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>{pageWords.askDelete(artifact.name)}</AlertDialogTitle>
          <AlertDialogDescription>{artifactWords.deleteNote}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{artifactWords.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            {artifactWords.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
