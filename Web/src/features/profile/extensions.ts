/**
 * Parts of a Bot's profile that other features own: the Vault page, and this chat's model,
 * thinking and context above the rows (`ChatModelSection` on the Mac, `PhoneChatSection` on
 * iPhone). A feature registers its part once, when its module loads; the profile shows it in the
 * Mac's order: the chat's section under the Bot, then Routines, Skills, Apps, Vault and Machine.
 */
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export interface ProfilePageProps {
  gateway: GatewayModel
  contact: Contact
}

export interface ProfilePageExtension {
  /** Its address under the profile (`/profile/<id>`), such as `vault`. */
  id: string
  title: string
  icon: LucideIcon
  /** Its row comes after this page's (`routines`, `skills`, `apps`), or last. */
  after?: string
  /** What's in it at a glance, for its row; `null` until it's known. Read it as a hook: it may subscribe. */
  useValue?: (props: ProfilePageProps) => string | null
  /** Loads what its row counts, when the profile opens. */
  load?: (props: ProfilePageProps) => void
  /** No row of its own: something else on the profile opens it, as the phone's Context row does. */
  hidden?: boolean
  render: (props: ProfilePageProps) => ReactNode
}

export interface ProfileSectionExtension {
  id: string
  /** Under the Bot's name and description, above the page rows. `open` opens a page of the profile. */
  render: (props: ProfilePageProps & { layout: 'panel' | 'page'; open?: (page: string) => void }) => ReactNode
}

const pages: ProfilePageExtension[] = []
const sections: ProfileSectionExtension[] = []

export function registerProfilePage(page: ProfilePageExtension) {
  if (!pages.some((item) => item.id === page.id)) pages.push(page)
}

export function registerProfileSection(section: ProfileSectionExtension) {
  if (!sections.some((item) => item.id === section.id)) sections.push(section)
}

export function profilePageExtensions(): readonly ProfilePageExtension[] {
  return pages
}

export function profileSectionExtensions(): readonly ProfileSectionExtension[] {
  return sections
}
