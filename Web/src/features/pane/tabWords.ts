/** What each of the side pane's tabs is called, and its icon. */
import { FileAudio, FileImage, FileText, FileVideo, File as FileIcon, Globe, LayoutGrid, type LucideIcon, MessagesSquare, Monitor, ScrollText, SquareTerminal, UserRound, UsersRound } from 'lucide-react'
import { type FileKind, fileKind } from '@/features/files/fileKind'
import type { Contact } from '@/model/contact'
import { libraryName } from '@/model/library/library'
import { type PaneTab, tabKey } from '@/model/pane/tabs'
import { shownName } from '@/model/sideChats/sideChat'
import type { SideChats } from '@/model/sideChats/SideChats'

export const fileIcons: Record<FileKind, LucideIcon> = { image: FileImage, pdf: FileText, markdown: FileText, text: FileText, audio: FileAudio, video: FileVideo, other: FileIcon }

export function tabIcon(tab: PaneTab, contact: Contact): LucideIcon {
  switch (tab.kind) {
    case 'space':
      return LayoutGrid
    case 'profile':
      return contact.kind === 'room' ? UsersRound : UserRound
    case 'browser':
      return Globe
    case 'computer':
      return Monitor
    case 'commands':
      return ScrollText
    case 'terminal':
      return SquareTerminal
    case 'sideChat':
      return MessagesSquare
    case 'file':
    case 'roomFile':
      return fileIcons[fileKind(tab.name)]
  }
}

/** Its name on the tab, among `tabs`: a second terminal has its number. `sideChats` has the names of those. */
export function tabTitle(tab: PaneTab, contact: Contact, tabs: readonly PaneTab[] = [], sideChats?: SideChats): string {
  switch (tab.kind) {
    case 'space':
      return 'Space'
    case 'profile':
      return contact.kind === 'room' ? 'Room Details' : 'Profile'
    case 'browser':
      return 'Browser'
    case 'computer':
      return 'Computer'
    case 'commands':
      return 'Commands'
    case 'terminal': {
      const place = tabs.filter(({ kind }) => kind === 'terminal').findIndex((item) => tabKey(item) === tabKey(tab))
      return place > 0 ? `Terminal ${place + 1}` : 'Terminal'
    }
    case 'sideChat':
      return shownName(sideChats?.get(tab.id))
    case 'file':
    case 'roomFile':
      return libraryName({ title: tab.name })
  }
}

/** The same with whose it is, for a window of its own. */
export function tabWindowTitle(tab: PaneTab, contact: Contact, sideChats?: SideChats): string {
  if (tab.kind === 'sideChat') return `${tabTitle(tab, contact, [], sideChats)} – ${contact.name}`
  return tab.kind === 'file' || tab.kind === 'roomFile' ? tabTitle(tab, contact) : `${contact.name}’s ${tabTitle(tab, contact)}`
}
