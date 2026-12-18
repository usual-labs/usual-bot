/**
 * Port of UsualUI/Profile/BotEditing.swift, DeleteBotSheet.swift and BotPicturePicker.swift: what
 * can be done to a Bot as a whole (Rename…, Change Picture…, Remove Picture, Hide Bot, Delete Bot…),
 * for the profile's ⋯ menu and the sidebar's.
 *
 * A menu asks for an edit with `askBotEdit`; one `BotEditorHost` on the page asks for what the edit
 * needs (a name, a typed confirmation) and makes the change. The profile mounts one, and the shell
 * may mount another at the top so the sidebar's items work with no profile open: only the first
 * host on the page draws.
 */
import { Camera, CircleUserRound, EyeOff, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { type MenuEntry, separator } from '@/components/menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { describeError } from '@/gateway/errors'
import { preparePicture } from '@/model/bots/botPictureFile'
import { deleteBot, hideBot, longestBotName, removeBotPicture, renameBot, setBotPicture } from '@/model/bots/editing'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'

/** A change to a Bot waiting on your input. */
export interface BotEdit {
  kind: 'rename' | 'delete'
  gateway: GatewayModel
  contact: Contact
  /** Told once the Bot is out of the sidebar (deleted), to close what showed it. */
  removed?: (contact: Contact) => void
}

// MARK: - The edit asked for, and which host answers

let edit: BotEdit | null = null
let problem: string | null = null
const hosts: symbol[] = []
const listeners = new Set<() => void>()
let snapshot = 0
const emit = () => {
  snapshot += 1
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Opens the dialog `next` needs. */
export function askBotEdit(next: BotEdit) {
  edit = next
  emit()
}

/** "That didn't work", with why. */
export function reportBotProblem(text: string) {
  problem = text
  emit()
}

/** Asks for a picture file and gives `contact` its middle square. Call it from a click, or the browser won't show the file chooser. */
export function chooseBotPicture(gateway: GatewayModel, contact: Contact) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void applyBotPicture(gateway, contact, file)
  })
  input.click()
}

/** Gives `contact` the picture in `file` (picked or dropped), or says why it didn't. */
export async function applyBotPicture(gateway: GatewayModel, contact: Contact, file: Blob) {
  const picture = await preparePicture(file)
  if (!picture) return reportBotProblem('That file isn’t a picture Usual Bot can read.')
  try {
    await setBotPicture(gateway, contact, picture)
  } catch (error) {
    reportBotProblem(`${contact.name}’s picture didn’t change. ${describeError(error)}`)
  }
}

export function removePicture(gateway: GatewayModel, contact: Contact) {
  removeBotPicture(gateway, contact).catch((error: unknown) => reportBotProblem(`${contact.name}’s picture is still there. ${describeError(error)}`))
}

export function hide(gateway: GatewayModel, contact: Contact, removed?: (contact: Contact) => void) {
  hideBot(gateway, contact).then(
    () => removed?.(contact),
    (error: unknown) => reportBotProblem(`${contact.name} wasn’t hidden. ${describeError(error)}`)
  )
}

/**
 * Rename, Change Picture, Remove Picture, Hide and Delete, for a ⋯ button or a context menu. While
 * nothing can change they're off, with the reason under them.
 */
export function botMenuEntries(
  gateway: GatewayModel,
  contact: Contact,
  options: { includesHide?: boolean; removed?: (contact: Contact) => void } = {}
): MenuEntry[] {
  const unavailable = gateway.botEditingUnavailable
  const off = unavailable !== null
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Rename…', icon: Pencil, disabled: off, onSelect: () => askBotEdit({ kind: 'rename', gateway, contact }) },
    { kind: 'item', label: 'Change Picture…', icon: Camera, disabled: off, onSelect: () => chooseBotPicture(gateway, contact) }
  ]
  if (contact.picture) {
    entries.push({ kind: 'item', label: 'Remove Picture', icon: CircleUserRound, disabled: off, onSelect: () => removePicture(gateway, contact) })
  }
  if (options.includesHide !== false) {
    entries.push({ kind: 'item', label: 'Hide Bot', icon: EyeOff, disabled: off, onSelect: () => hide(gateway, contact, options.removed) })
  }
  if (gateway.canDeleteBot(contact)) {
    entries.push(separator, {
      kind: 'item',
      label: 'Delete Bot…',
      icon: Trash2,
      destructive: true,
      disabled: off,
      onSelect: () => askBotEdit({ kind: 'delete', gateway, contact, removed: options.removed })
    })
  }
  if (unavailable) entries.push({ kind: 'note', label: unavailable })
  return entries
}

// The sidebar's menu has Hide Bot and the reason already; it gets the rest.
registerRowMenu(({ gateway, contact, removed }) =>
  contact.kind === 'agent' ? botMenuEntries(gateway, contact, { includesHide: false, removed }).filter((entry) => entry.kind !== 'note') : []
)

// MARK: - The host

/** Answers `askBotEdit`: the rename and delete dialogs, and "That didn't work". Mount one near the top of the page. */
export function BotEditorHost() {
  const [self] = useState(() => Symbol('host'))
  useEffect(() => {
    hosts.push(self)
    emit()
    return () => {
      hosts.splice(hosts.indexOf(self), 1)
      emit()
    }
  }, [self])
  useSyncExternalStore(subscribe, () => snapshot)
  if (hosts[0] !== self) return null
  const close = () => {
    edit = null
    emit()
  }
  return (
    <>
      {edit?.kind === 'rename' && <RenameDialog key={edit.contact.id} edit={edit} close={close} />}
      {edit?.kind === 'delete' && <DeleteBotSheet key={edit.contact.id} edit={edit} close={close} />}
      <AlertDialog
        open={problem !== null}
        onOpenChange={(open) => {
          if (!open) {
            problem = null
            emit()
          }
        }}
      >
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>That didn’t work</AlertDialogTitle>
            <AlertDialogDescription>{problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function RenameDialog({ edit, close }: { edit: BotEdit; close: () => void }) {
  const [name, setName] = useState(edit.contact.name)
  const id = useId()
  const trimmed = name.trim()
  const canRename = trimmed !== '' && trimmed.length <= longestBotName
  const rename = () => {
    if (!canRename) return
    close()
    renameBot(edit.gateway, edit.contact, trimmed).catch((error: unknown) =>
      reportBotProblem(`“${edit.contact.name}” wasn’t renamed. ${describeError(error)}`)
    )
  }
  return (
    <SheetForm title="Rename Bot" description="Only the name changes." cancel={close} action={{ title: 'Rename', enabled: canRename, perform: rename }}>
      <SheetSection footer="Only the name changes. Its chats, routines and settings stay as they are.">
        <label htmlFor={id} className="sr-only">
          Bot name
        </label>
        <Input id={id} value={name} maxLength={longestBotName + 20} autoFocus onChange={(event) => setName(event.target.value)} placeholder="Bot name" />
      </SheetSection>
    </SheetForm>
  )
}

/** Comparing what was typed with the Bot's name, ignoring case and accents, as Foundation's compare does. */
export function sameName(typed: string, name: string): boolean {
  const fold = (text: string) =>
    text
      .trim()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase()
  return fold(typed) === fold(name)
}

/** What deleting it now would cut short, if anything. */
export function activityNote(contact: Contact): string | null {
  if (contact.activity === 'working') return `${contact.name} is working on something. Deleting it stops that.`
  if (contact.activity === 'needsYou') return `${contact.name} is waiting on you. Deleting it drops that request.`
  return null
}

/**
 * Deleting a Bot loses its whole Hermes profile, so it asks you to type the Bot's name first, as
 * `hermes profile delete` does. Nothing is the default button, so Return can't delete.
 */
function DeleteBotSheet({ edit, close }: { edit: BotEdit; close: () => void }) {
  const { gateway } = edit
  const contact = gateway.contacts.find((item) => item.id === edit.contact.id) ?? edit.contact
  const rooms = gateway.roomsIncluding(contact)
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const id = useId()
  const canDelete = !deleting && sameName(typed, contact.name)
  const submit = async () => {
    if (!canDelete) return
    setDeleting(true)
    setFailure(null)
    try {
      await deleteBot(gateway, contact)
      close()
      edit.removed?.(contact)
    } catch (error) {
      setFailure(`${contact.name} wasn’t deleted. ${describeError(error)}`)
      setDeleting(false)
    }
  }
  const note = activityNote(contact)
  const list = new Intl.ListFormat(undefined, { type: 'conjunction' })
  return (
    <SheetForm
      title={`Delete “${contact.name}”?`}
      cancel={close}
      action={{ title: 'Delete Bot', destructive: true, isDefault: false, enabled: canDelete, perform: () => void submit() }}
      busy={deleting ? 'Deleting…' : null}
    >
      <SheetSection>
        <div className="flex flex-col gap-2 text-[13.5px] text-secondary-ink">
          <p>
            This deletes {contact.name}’s Hermes profile from the gateway, with everything in it: its chats, routines, skills, memory, vault, keys and apps. It goes
            from every app, and it can’t be undone.
          </p>
          {note && <p>{note}</p>}
          {rooms.length > 0 && (
            <p>It stays listed in {list.format(rooms.map((room) => room.name))}, but can’t answer there any more. Delete a room to be rid of it.</p>
          )}
        </div>
      </SheetSection>
      <SheetSection title={<label htmlFor={id}>Type {contact.name} to confirm</label>} footer={failure && <span className="text-danger" role="alert">{failure}</span>}>
        <Input
          id={id}
          value={typed}
          placeholder={contact.name}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          aria-label={`Type the Bot’s name, ${contact.name}, to confirm`}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            // Return mustn't delete: the form's default would.
            if (event.key === 'Enter') event.preventDefault()
          }}
        />
      </SheetSection>
    </SheetForm>
  )
}

// MARK: - Dropping a picture on a Bot

/** A picture dropped on the avatar becomes the Bot's. Returns the handlers for the drop target and whether something is over it. */
export function usePictureDrop(enabled: boolean, picked: (file: File) => void) {
  const [isTarget, setTarget] = useState(false)
  const hasFile = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes('Files')
  return {
    isTarget,
    handlers: {
      onDragOver: (event: React.DragEvent) => {
        if (!enabled || !hasFile(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setTarget(true)
      },
      onDragLeave: () => setTarget(false),
      onDrop: (event: React.DragEvent) => {
        setTarget(false)
        if (!enabled) return
        const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith('image/')) ?? event.dataTransfer.files[0]
        if (!file) return
        event.preventDefault()
        picked(file)
      }
    }
  }
}
