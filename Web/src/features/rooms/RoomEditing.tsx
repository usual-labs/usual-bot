/**
 * Port of UsualUI/Room/RoomEditing.swift (`RoomEditing`, `RoomEdit`, `roomEditor`): renaming and
 * deleting a room, from the sidebar's menu and the room's panel.
 *
 * A menu asks with `askRoomEdit`; one `RoomEditorHost` on the page asks for what the edit needs (a
 * name, a confirmation) and makes the change. The shell mounts one, so the sidebar's items work
 * with no panel open; only the first host on the page draws.
 */
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'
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
import { Input } from '@/components/ui/input'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import { describeError } from '@/gateway/errors'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { deleteRoom, renameRoom, roomEditingUnavailable } from '@/model/rooms/roomEditing'

/** As long as the gateway takes. */
export const longestRoomName = 200

/** A change to a room waiting on your input. */
export interface RoomEdit {
  kind: 'rename' | 'delete'
  gateway: GatewayModel
  contact: Contact
  /** Told once the room is gone, to close what showed it. */
  removed?: (contact: Contact) => void
}

let edit: RoomEdit | null = null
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
export function askRoomEdit(next: RoomEdit) {
  edit = next
  emit()
}

/** "That didn't work", with why. */
function reportRoomProblem(text: string) {
  problem = text
  emit()
}

/** Rename Room… and Delete Room…, for a menu. While nothing can change they're off, with the reason under them. */
export function roomMenuEntries(gateway: GatewayModel, contact: Contact, removed?: (contact: Contact) => void): MenuEntry[] {
  const unavailable = roomEditingUnavailable(gateway)
  const off = unavailable !== null
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Rename Room…', icon: Pencil, disabled: off, onSelect: () => askRoomEdit({ kind: 'rename', gateway, contact }) },
    { kind: 'item', label: 'Delete Room…', icon: Trash2, destructive: true, disabled: off, onSelect: () => askRoomEdit({ kind: 'delete', gateway, contact, removed }) }
  ]
  if (unavailable) entries.push({ kind: 'note', label: unavailable })
  return entries
}

registerRowMenu(({ gateway, contact, removed }) => (contact.kind === 'room' ? roomMenuEntries(gateway, contact, removed) : []))

/** Answers `askRoomEdit`: the rename and delete dialogs, and "That didn't work". */
export function RoomEditorHost() {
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
      {edit?.kind === 'rename' && <RenameRoomSheet key={edit.contact.id} edit={edit} close={close} />}
      {edit?.kind === 'delete' && <DeleteRoomDialog key={edit.contact.id} edit={edit} close={close} />}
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

function RenameRoomSheet({ edit, close }: { edit: RoomEdit; close: () => void }) {
  const [name, setName] = useState(edit.contact.name)
  const id = useId()
  const trimmed = name.trim()
  const canRename = trimmed !== '' && Array.from(trimmed).length <= longestRoomName
  const rename = () => {
    if (!canRename) return
    close()
    renameRoom(edit.gateway, edit.contact, trimmed).catch((error: unknown) => reportRoomProblem(`“${edit.contact.name}” wasn’t renamed. ${describeError(error)}`))
  }
  return (
    <SheetForm title="Rename Room" description="The new name shows for everyone in the room." cancel={close} action={{ title: 'Rename', enabled: canRename, perform: rename }}>
      <SheetSection footer="It changes for everyone in the room, in every app.">
        <label htmlFor={id} className="sr-only">
          Room name
        </label>
        <Input id={id} value={name} autoFocus placeholder="Room name" onChange={(event) => setName(event.target.value)} />
      </SheetSection>
    </SheetForm>
  )
}

function DeleteRoomDialog({ edit, close }: { edit: RoomEdit; close: () => void }) {
  const remove = () => {
    close()
    deleteRoom(edit.gateway, edit.contact).then(
      () => edit.removed?.(edit.contact),
      (error: unknown) => reportRoomProblem(`“${edit.contact.name}” wasn’t deleted. ${describeError(error)}`)
    )
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent className="bg-floating">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{edit.contact.name}”?</AlertDialogTitle>
          <AlertDialogDescription>The room and its messages will be gone for good, and any Bot still answering stops. The Bots themselves aren’t affected.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {/* Cancel takes focus, so Return can't delete. */}
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            Delete Room
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
