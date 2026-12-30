/**
 * What the Library or one chat's Space holds, read again when the chats change: after a pause, as a reply
 * changes them many times a second. The first read doesn't wait. Chats and rooms don't tell the gateway
 * when they change, so each is followed here, and only a change of `libraryRevision` counts.
 */
import { useEffect, useState } from 'react'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryContents, libraryContents, libraryRevision, type SpaceContents, spaceContents } from '@/model/library/library'

/** Every chat's. `null` until the first read. */
export function useLibrary(gateway: GatewayModel): LibraryContents | null {
  return useHeld(gateway, null, () => libraryContents(gateway))
}

/** One chat's or room's. `null` until the first read. */
export function useSpace(gateway: GatewayModel, contact: Contact): SpaceContents | null {
  return useHeld(gateway, contact.id, () => spaceContents(gateway, gateway.contact(contact.id) ?? contact))
}

function useHeld<T>(gateway: GatewayModel, contactId: string | null, read: () => T): T | null {
  const revise = () => libraryRevision(gateway, contactId === null ? undefined : (gateway.contact(contactId) ?? undefined))
  const [revision, setRevision] = useState(revise)
  const [held, setHeld] = useState<T | null>(null)
  const built = held !== null
  useEffect(() => {
    const check = () => setRevision(revise())
    let stops: (() => void)[] = []
    const follow = () => {
      for (const stop of stops) stop()
      const chats = contactId === null ? [...gateway.threads.values(), ...gateway.rooms.values()] : [gateway.threads.get(contactId), gateway.rooms.get(contactId)]
      stops = chats.flatMap((chat) => (chat ? [chat.subscribe(check)] : []))
    }
    follow()
    check()
    const stopGateway = gateway.subscribe(() => {
      follow()
      check()
    })
    return () => {
      stopGateway()
      for (const stop of stops) stop()
    }
    // `revise` reads only what's named here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contactId])
  useEffect(() => {
    const timer = setTimeout(() => setHeld(read()), built ? 400 : 0)
    return () => clearTimeout(timer)
    // `built` only decides the wait; a change of it alone needn't read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contactId, revision])
  return held
}
