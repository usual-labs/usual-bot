/**
 * Port of UsualUI/Profile/ProfilePanel.swift and ProfilePhone.swift: a Bot's card. Who it is, on a
 * wide page a button for a call, Find, its computer, browser and terminal, what it left running, a
 * row for each of its pages (routines, skills, apps, vault, the machine it runs on) and its next
 * routines. In the side panel (`layout: 'panel'`, the Mac) a row opens its page in place with a
 * back button, and ⋯ holds the chat's link, window and export, then Rename, picture, Hide and Delete; on a phone (`layout: 'page'`) the Bot
 * is centred at the top, as a contact's info page, with Hide and Delete at the end.
 *
 * The page in view is the profile's address (`/profile/<page>`) when the shell passes `page` and
 * `onPageChange`, so a reload lands on it; without them it's kept here.
 */
import { ChevronLeft, Ellipsis, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries, separator } from '@/components/menu'
import { Reveal } from '@/components/Reveal'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useGateway, useThread } from '@/model/react'
import { AppsPage } from '@/features/apps/AppsPage'
import { ChatAlertsSection } from '@/features/notifications/ChatAlertsControls'
import { BotActionButtons } from '@/features/profile/BotActionButtons'
import { BackUpSection } from '@/features/profile/BackUpSection'
import { applyBotPicture, askBotEdit, BotEditorHost, botMenuEntries, hide, usePictureDrop } from '@/features/profile/BotEditing'
import { type ProfilePageProps, profilePageExtensions, profileSectionExtensions } from '@/features/profile/extensions'
import { MachinePage } from '@/features/profile/MachinePage'
import { NextRoutines, type ProfilePage, ProfileRows, pageTitles } from '@/features/profile/ProfileRows'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { RunningSection } from '@/features/profile/RunningSection'
import { SkillsPage } from '@/features/profile/SkillsPage'
import { useShell } from '@/features/shell/ShellContext'
import { chatCopyEntries } from '@/features/thread/chatMore'
import { RoutinesPage } from '@/features/routines/RoutinesPage'

export interface BotProfileProps {
  gatewayId: string
  contactId: string
  layout: 'panel' | 'page'
  /** Closes the profile: the panel's ✕, the phone's back. Absent where the shell draws its own. */
  onClose?: () => void
  /** The page in view, `''` for the Bot itself: the address's `/profile/<page>`. */
  page?: string
  onPageChange?: (page: string) => void
  /** The Bot was hidden or deleted: close what showed it. Absent, `onClose` is called. */
  onRemoved?: (contactId: string) => void
}

export function BotProfile(props: BotProfileProps) {
  const gateway = useGateway(props.gatewayId)
  const contact = gateway?.contacts.find((item) => item.id === props.contactId && item.kind === 'agent') ?? null
  if (!gateway || !contact) {
    return (
      <div className="grid h-full place-items-center p-6 text-center text-[13.5px] text-secondary-ink">
        <p>{gateway ? 'This Bot isn’t on the gateway any more, or it’s hidden.' : 'This gateway isn’t the one in use.'}</p>
      </div>
    )
  }
  // Per Bot, so nothing typed for one can carry over to the next.
  return <Profile key={contact.id} {...props} gateway={gateway} contact={contact} />
}

function Profile({ gateway, contact, layout, onClose, page: shownPage, onPageChange, onRemoved }: BotProfileProps & { gateway: GatewayModel; contact: Contact }) {
  const features = profileFeatures(gateway)
  const routines = features.routines(contact)
  const skills = features.skills(contact)
  const apps = features.apps(contact)
  const connectors = features.connectors(contact)
  const extensions = profilePageExtensions()
  const shell = useShell()
  const thread = useThread(contact.id)
  const pageProps: ProfilePageProps = { gateway, contact }
  const [ownPage, setOwnPage] = useState('')
  const page = shownPage ?? ownPage
  const open = (next: ProfilePage) => (onPageChange ? onPageChange(next) : setOwnPage(next))
  const online = gateway.linkState.kind === 'online'
  const removed = () => (onRemoved ? onRemoved(contact.id) : onClose?.())

  // The rows' counts; each page reloads its own when opened.
  useEffect(() => {
    if (!online) return
    void routines.refresh()
    void skills.refresh()
    void apps.refresh()
    for (const extension of profilePageExtensions()) extension.load?.({ gateway, contact })
    // Once per Bot and each time the gateway comes back, not on every change to the Bot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routines, skills, apps, online])

  const extension = extensions.find((item) => item.id === page)
  const title = pageTitles[page] ?? extension?.title
  const body =
    page === 'routines' ? (
      <RoutinesPage list={routines} agentName={contact.name} online={online} />
    ) : page === 'skills' ? (
      <SkillsPage list={skills} agentName={contact.name} online={online} />
    ) : page === 'apps' ? (
      <AppsPage list={apps} connectors={connectors} agentName={contact.name} online={online} />
    ) : page === 'machine' ? (
      <MachinePage gateway={gateway} contact={contact} skills={skills} />
    ) : extension ? (
      extension.render(pageProps)
    ) : null

  const back = () => open('')
  const phone = layout === 'page'
  const menu = (includesHide: boolean) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={phone ? 'Edit Bot' : 'More'} icon={Ellipsis} size={phone ? 44 : 32} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 bg-floating shadow-float">
        <DropdownMenuEntries entries={[...(phone ? [] : chatCopyEntries(shell, gateway, contact, thread)), separator, ...botMenuEntries(gateway, contact, { includesHide, removed })]} />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div
      className={phone ? 'relative flex h-full min-h-0 flex-col bg-window' : 'relative flex h-full min-h-0 flex-col bg-pane'}
      onKeyDown={(event) => {
        // Esc and ⌘[ go back to the Bot from a page, as on the Mac.
        if (!body || event.defaultPrevented) return
        if (event.key === 'Escape' || (event.key === '[' && (event.metaKey || event.ctrlKey))) {
          event.preventDefault()
          back()
        }
      }}
    >
      <BotEditorHost />
      {/* On a phone this is the page's bar, with its one Back and 44 px targets. */}
      <div className={phone ? 'flex h-[60px] shrink-0 items-center gap-2 px-3' : 'flex shrink-0 items-center gap-2 px-2 pt-2 pb-1'}>
        {body ? (
          <IconButton
            label={phone ? `Back to ${contact.name}’s Profile` : `Back to ${contact.name}`}
            tip={phone ? undefined : `Back to ${contact.name} (⌘[)`}
            icon={ChevronLeft}
            size={phone ? 44 : 32}
            onClick={back}
          />
        ) : (
          phone && onClose && <IconButton label={`Back to ${contact.name}`} icon={ChevronLeft} size={44} onClick={onClose} />
        )}
        <span className="flex-1" />
        {!body && menu(layout === 'panel')}
        {layout === 'panel' && onClose && <IconButton label="Close" icon={X} size={32} onClick={onClose} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {body ? (
          <>
            {/* A page's title and whose it is, at the top of the page. */}
            <div className="flex items-center gap-2.5 px-5 pt-1 pb-2">
              <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={32} />
              <div className="flex min-w-0 flex-col">
                <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
                <span className="truncate text-[13px] text-secondary-ink">{contact.name}</span>
              </div>
            </div>
            {body}
          </>
        ) : (
          <Overview gateway={gateway} contact={contact} layout={layout} pageProps={pageProps} open={open} lists={{ routines, skills, apps }} removed={removed} />
        )}
      </div>
    </div>
  )
}

function Overview({
  gateway,
  contact,
  layout,
  pageProps,
  open,
  lists,
  removed
}: {
  gateway: GatewayModel
  contact: Contact
  layout: 'panel' | 'page'
  pageProps: ProfilePageProps
  open: (page: ProfilePage) => void
  lists: Pick<Parameters<typeof ProfileRows>[0], 'routines' | 'skills' | 'apps'>
  removed: () => void
}) {
  const editing = gateway.botEditingUnavailable === null
  const drop = usePictureDrop(editing, (file) => void applyBotPicture(gateway, contact, file))
  const phone = layout === 'page'
  const thread = useThread(contact.id)
  const avatar = (size: number) => (
    <div {...drop.handlers} className="relative shrink-0 rounded-full" aria-label={editing ? `${contact.name}’s picture. Drop a picture here to change it.` : undefined}>
      <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={size} />
      {drop.isTarget && <span className="absolute inset-0 rounded-full border-2 border-dashed border-ink/40" aria-hidden="true" />}
    </div>
  )
  return (
    <div className="flex flex-col gap-5 px-4 pb-8">
      {phone ? (
        <div className="flex flex-col items-center gap-1 pt-2 text-center">
          <div className="pb-2">{avatar(96)}</div>
          <h2 className="line-clamp-2 text-[26px] font-bold text-ink">{contact.name}</h2>
          <StatusLine gateway={gateway} contact={contact} />
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 px-1 pt-1">
          <div className="flex items-center gap-3">
            {avatar(56)}
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="line-clamp-2 text-[20px] font-semibold text-ink">{contact.name}</h2>
              <StatusLine gateway={gateway} contact={contact} />
            </div>
          </div>
          {contact.details?.description && <About text={contact.details.description} limit={140} />}
        </div>
      )}
      {phone && contact.details?.description && (
        <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5">
          <p className="text-[12px] text-secondary-ink">About</p>
          <About text={contact.details.description} limit={120} ink />
        </div>
      )}
      {!phone && <BotActionButtons gateway={gateway} contact={contact} />}
      <Reveal>{thread && thread.runningProcesses.length > 0 ? <RunningSection thread={thread} /> : null}</Reveal>
      {profileSectionExtensions().map((section) => (
        <div key={section.id}>{section.render({ ...pageProps, layout, open })}</div>
      ))}
      <ChatAlertsSection gateway={gateway} contact={contact} />
      <ProfileRows {...lists} extensions={profilePageExtensions()} props={pageProps} open={open} />
      <NextRoutines list={lists.routines} open={() => open('routines')} />
      <BackUpSection gateway={gateway} contact={contact} />
      {phone && (
        <ProfileSection
          footer={gateway.botEditingUnavailable ?? 'A hidden Bot keeps working and comes back from Settings › General.'}
        >
          {/* Hide and Delete at the end, as a contact's page puts its destructive actions. */}
          <Button type="button" variant="ghost" className="h-11 justify-start rounded-none px-3.5 font-normal" disabled={!editing} onClick={() => hide(gateway, contact, () => removed())}>
            Hide Bot
          </Button>
          {gateway.canDeleteBot(contact) && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 justify-start rounded-none px-3.5 font-normal text-danger hover:text-danger"
              disabled={!editing}
              onClick={() => askBotEdit({ kind: 'delete', gateway, contact, removed: () => removed() })}
            >
              Delete Bot
            </Button>
          )}
        </ProfileSection>
      )}
    </div>
  )
}

/** What the Bot is doing, or why it can't be reached. */
function StatusLine({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const kind = gateway.linkState.kind
  const status =
    kind === 'connecting'
      ? 'Connecting…'
      : kind === 'offline'
        ? 'Offline'
        : contact.activity === 'working'
          ? 'Working'
          : contact.activity === 'needsYou'
            ? 'Needs you'
            : 'Online'
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-secondary-ink">
      {/* The sidebar badge's colour for a Bot that needs you; otherwise the connection's. */}
      <span className={cn('size-[7px] rounded-full', kind !== 'online' ? 'bg-secondary-ink' : contact.activity === 'needsYou' ? 'bg-needs-you-ink' : 'bg-online')} aria-hidden="true" />
      {status}
    </p>
  )
}

/** The Bot's description, cut to three lines until More. */
function About({ text, limit, ink = false }: { text: string; limit: number; ink?: boolean }) {
  const [whole, setWhole] = useState(false)
  return (
    <div className="flex flex-col items-start gap-0.5">
      <p className={cn('text-[13.5px] whitespace-pre-wrap select-text', ink ? 'text-ink' : 'text-secondary-ink', !whole && 'line-clamp-3')}>{text}</p>
      {text.length > limit && (
        <button type="button" className="cursor-pointer text-[13px] text-new-line hover:underline" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}
