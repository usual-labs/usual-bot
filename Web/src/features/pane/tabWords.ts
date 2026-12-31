/** What each of the side pane's tabs is called, and its icon. */
import { AppWindow, FileAudio, FileImage, FileText, FileVideo, File as FileIcon, Globe, LayoutGrid, type LucideIcon, MessagesSquare, Monitor, ScrollText, SquareTerminal, UserRound, UsersRound } from 'lucide-react'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { type FileKind, fileKind } from '@/features/files/fileKind'
import { type Artifact, nameFromId } from '@/model/artifacts/artifact'
import { widgetName } from '@/model/chat/widgetDirective'
import type { Contact } from '@/model/contact'
import { libraryName } from '@/model/library/library'
import { type ArtifactTab, type PaneTab, tabKey } from '@/model/pane/tabs'
import { shownName } from '@/model/sideChats/sideChat'
import type { SideChats } from '@/model/sideChats/SideChats'

export const fileIcons: Record<FileKind, LucideIcon> = { image: FileImage, pdf: FileText, markdown: FileText, text: FileText, audio: FileAudio, video: FileVideo, other: FileIcon }

/** Where the tabs that have names of their own find them (`useTabNames`). */
export interface TabNames {
  sideChats?: SideChats
  artifact?: (tab: ArtifactTab) => Artifact | null
}

export function tabIcon(tab: PaneTab, contact: Contact, names?: TabNames): LucideIcon {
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
    case 'artifact':
      return artifactIcon[names?.artifact?.(tab)?.icon ?? 'page']
    case 'widget':
      return AppWindow
    case 'file':
    case 'roomFile':
      return fileIcons[fileKind(tab.name)]
  }
}

/** Its name on the tab, among `tabs`: a second terminal has its number. */
export function tabTitle(tab: PaneTab, contact: Contact, tabs: readonly PaneTab[] = [], names?: TabNames): string {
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
      return shownName(names?.sideChats?.get(tab.id))
    case 'artifact':
      return names?.artifact?.(tab)?.name ?? nameFromId(tab.id)
    case 'widget':
      return widgetName(tab.path)
    case 'file':
    case 'roomFile':
      return libraryName({ title: tab.name })
  }
}

/** The same with whose it is, for a window of its own. */
export function tabWindowTitle(tab: PaneTab, contact: Contact, names?: TabNames): string {
  if (tab.kind === 'sideChat' || tab.kind === 'artifact' || tab.kind === 'widget') return `${tabTitle(tab, contact, [], names)} – ${contact.name}`
  return tab.kind === 'file' || tab.kind === 'roomFile' ? tabTitle(tab, contact) : `${contact.name}’s ${tabTitle(tab, contact)}`
}
