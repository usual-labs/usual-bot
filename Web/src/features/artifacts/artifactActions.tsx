/** An artifact's menu on the Mac, and what it does its own way there: tabs, windows and the question before deleting. */
import type { ComponentType } from 'react'
import { toast } from 'sonner'
import type { MenuEntry } from '@/components/menu'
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
import { artifactEntries, type ArtifactPlace, askToFix, choose, type Failed, putInBox } from '@/features/artifacts/artifactMenu'
import { type ShellNavigation, tabPath, useShellNavigation } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { useShell } from '@/features/shell/ShellContext'
import { describeError } from '@/gateway/errors'
import { isOwnWindow, ownWindowKind } from '@/lib/ownWindow'
import type { Artifact, PageFailure } from '@/model/artifacts/artifact'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import type { ArtifactOwner } from '@/model/artifacts/shown'
import { artifactWords, pageWords } from '@/model/artifacts/words'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { closeArtifact, panesOf } from '@/model/pane/panes'
import { artifactIn, tabKey } from '@/model/pane/tabs'
import { useLabs } from '@/model/settings/labs'

export const sayFailed: Failed = (title, error) => void toast.error(title, { description: describeError(error) })

/** Whose side pane a chat's tabs are in: a side chat's are in its Bot's. */
const paneOf = (gateway: GatewayModel, contact: Contact) => gateway.sideChats.ownerOf(contact.id)

/** Its tab comes right after Space, and stays when you close the others. */
export function pin(gateway: GatewayModel, contact: Contact, bot: BotArtifacts, artifact: Artifact) {
  choose(bot, artifact, { pinned: !artifact.isPinned }, sayFailed)
  if (!artifact.isPinned && !isOwnWindow()) panesOf(gateway).move(paneOf(gateway, contact), tabKey(artifactIn(contact, bot.profile, artifact.id)), 0)
}

/** Puts `words` in the chat's message box, for you to finish and send. */
function draft(gateway: GatewayModel, contact: Contact, navigation: ShellNavigation, words: string) {
  putInBox(gateway, contact, words)
  if (ownWindowKind() !== 'tab') return
  // The message box is in the main window, which reads what this one saved.
  gateway.drafts.save()
  navigation.openContact(contact.id)
}

export function useAskToFix(place: ArtifactPlace): (artifact: Pick<Artifact, 'id' | 'name'>, failure: PageFailure | null) => void {
  const navigation = useShellNavigation()
  return (artifact, failure) => askToFix(place, artifact, failure, (words) => draft(place.gateway, place.contact, navigation, words))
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
  const entries = artifactEntries({ gateway, contact, owner }, artifact, artifactWakes, {
    open: inTab ? undefined : () => navigation.openTab(tab),
    openInWindow: inTab && isOwnWindow() ? undefined : () => openInOwnWindow(tabPath(gateway.id, paneOf(gateway, contact), tab)),
    showInChat: item === null ? undefined : () => navigation.openContact(contact.id, { messageId: item }),
    // Its tab has a button for it.
    pin: inTab || !owner.isChats ? undefined : () => pin(gateway, contact, bot, artifact),
    draft: (words) => draft(gateway, contact, navigation, words),
    askDelete: () => shell.showDialog((close) => <DeleteArtifact gateway={gateway} bot={bot} artifact={artifact} close={close} />),
    failed: sayFailed
  })
  return <Entries entries={entries} />
}

function DeleteArtifact({ gateway, bot, artifact, close }: { gateway: GatewayModel; bot: BotArtifacts; artifact: Artifact; close: () => void }) {
  // The panes are the main window's: a window of its own says the artifact is gone.
  const remove = () => void bot.remove(artifact.id).then(() => !isOwnWindow() && closeArtifact(gateway, bot.profile, artifact.id), (error: unknown) => sayFailed(`Couldn’t delete ${artifact.name}`, error))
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
