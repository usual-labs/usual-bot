/**
 * What another app shared to Usual Bot (the Mac's Share menu, the iPhone's share sheet). Nothing is sent from
 * the share: you pick a Bot or room, and it goes into that chat's message box.
 */
export interface SharedItem {
  /** What goes in the message box: the shared text or link. */
  text: string
  files: File[]
}

/** Why `item` can't go to `contact`: rooms take text only, like the room's message box. */
export function shareRefusal(item: SharedItem | null, contact: { kind: string }): string | null {
  return contact.kind !== 'agent' && item?.files.length ? 'Rooms take text and links only. Pick a Bot to send files.' : null
}
