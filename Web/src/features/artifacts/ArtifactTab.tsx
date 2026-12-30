/**
 * An artifact in its tab: a thin bar with when it was last updated, Pin and a menu, and under it the page, which
 * fills the rest. In the page's place it says what it is instead: being made, deleted, or stopped working.
 */
import { CircleAlert, Ellipsis, Globe, LoaderCircle, type LucideIcon, Pin, Trash2, WifiOff, Wrench } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useSyncExternalStore } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useMinutes } from '@/components/useMinutes'
import { ArtifactMenu, askToFix, choose, pin } from '@/features/artifacts/artifactActions'
import { ArtifactFrames } from '@/features/artifacts/ArtifactFrames'
import { useShellNavigation } from '@/features/shell/navigation'
import { isOwnWindow, ownWindowKind } from '@/lib/ownWindow'
import { cn } from '@/lib/utils'
import { type Artifact, type ArtifactSite, nameFromId } from '@/model/artifacts/artifact'
import { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { type ArtifactOwner, ownerIn } from '@/model/artifacts/shown'
import { artifactWords, barWords, pageWords } from '@/model/artifacts/words'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { type ArtifactTab as Tab, tabKey } from '@/model/pane/tabs'

export function ArtifactTab({ gateway, contact, tab }: { gateway: GatewayModel; contact: Contact; tab: Tab }) {
  const { id } = tab
  const owner = ownerIn(gateway, contact, tab.profile)
  const bot = artifactsOf(gateway).of(owner.profile)
  // A room's member has no chat here for the page to write to.
  const { isChats } = owner
  const contactId = contact.id
  const page = useModel(
    useMemo(
      () => new ArtifactPage(bot, id, { send: isChats ? (prompt) => gateway.thread(contactId).sendFromWidget(prompt) : null, open: (url) => void window.open(url, '_blank', 'noopener,noreferrer') }),
      [bot, id, isChats, gateway, contactId]
    )
  )
  useEffect(() => page.start(), [page])
  useOwnWindowChat(gateway, contact, isChats)
  const { artifact, phase } = page
  const name = artifact?.name ?? bot.deleted.get(id) ?? nameFromId(id)
  const isRunning = phase.kind === 'running'
  return (
    <section aria-label={name} className="flex h-full min-h-0 flex-col bg-pane" data-slot="artifact">
      {artifact && phase.kind !== 'gone' && <Bar gateway={gateway} contact={contact} owner={owner} bot={bot} page={page} artifact={artifact} />}
      {isRunning && page.keptFrom !== null && (
        <p role="status" className="m-0 flex shrink-0 items-center gap-2.5 bg-bubble px-4 py-2.5 text-[13px] text-ink">
          <WifiOff aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
          {pageWords.offline(page.keptFrom)}
        </p>
      )}
      {isRunning && artifact && page.siteAsked && page.keptFrom === null && <SiteAsked name={name} owner={owner} site={page.siteAsked} answer={(allowed) => choose(bot, artifact, { site: { host: page.siteAsked!.host, allowed } })} />}
      <div className="relative min-h-0 flex-1">
        {isRunning && <ArtifactFrames page={page} name={name} canSend={isChats} />}
        {page.isBroken && artifact ? (
          <Broken gateway={gateway} contact={contact} owner={owner} bot={bot} page={page} artifact={artifact} />
        ) : (
          !isRunning && <Instead gateway={gateway} contact={contact} tab={tab} owner={owner} page={page} name={name} />
        )}
      </div>
    </section>
  )
}

/** In a window of its own there's no conversation beside it that would open the chat, for the page to write to. */
function useOwnWindowChat(gateway: GatewayModel, contact: Contact, isChats: boolean) {
  const isOnline = useSyncExternalStore(gateway.subscribe, () => gateway.linkState.isOnline)
  const isAlone = isChats && ownWindowKind() === 'tab'
  const { id } = contact
  useEffect(() => {
    const bot = isAlone && isOnline ? gateway.contact(id) : null
    if (bot) gateway.openThread(bot)
  }, [gateway, id, isAlone, isOnline])
}

interface BarProps {
  gateway: GatewayModel
  contact: Contact
  owner: ArtifactOwner
  bot: BotArtifacts
  page: ArtifactPage
  artifact: Artifact
}

function Bar({ gateway, contact, owner, bot, page, artifact }: BarProps) {
  useMinutes()
  const navigation = useShellNavigation()
  // Something in it failed and the rest still shows. In the words' place, so the page stays where it is.
  const isHurt = page.failure !== null && !page.failure.isBlank
  return (
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b border-border pr-2.5 pl-4">
      {!owner.isChats && owner.bot && <AgentAvatar contact={owner.bot} size={20} showsStatus={false} />}
      {isHurt ? (
        <p role="status" className="m-0 flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-ink">
          <CircleAlert aria-hidden="true" className="size-3.5 shrink-0 text-needs-you-ink" />
          <span className="truncate">{artifactWords.somethingFailed}</span>
          {!bot.isAskedToFix(artifact.id) && (
            <button
              type="button"
              aria-label={pageWords.askToFix(owner.name)}
              title={pageWords.askToFix(owner.name)}
              onClick={() => askToFix(gateway, contact, owner, navigation, artifact, page.failure)}
              className="shrink-0 rounded-[6px] px-1.5 py-1 font-medium text-new-line outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {artifactWords.fix}
            </button>
          )}
        </p>
      ) : (
        <p className="m-0 min-w-0 flex-1 truncate text-[12.5px] text-secondary-ink">{barWords(artifact, owner.isChats ? null : owner.name)}</p>
      )}
      <div className="flex shrink-0 gap-0.5">
        {owner.isChats && (
          <IconButton
            look="plain"
            size={32}
            icon={Pin}
            label={artifact.isPinned ? artifactWords.unpin : artifactWords.pin}
            pressed={artifact.isPinned}
            className={cn('rounded-[9px]', artifact.isPinned && 'text-ink')}
            onClick={() => pin(gateway, contact, bot, artifact)}
          />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton look="plain" size={32} icon={Ellipsis} label={`${artifact.name} ${artifactWords.options}`} tip={artifactWords.options} className="rounded-[9px]" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-60 bg-floating shadow-float">
            <ArtifactMenu as={DropdownMenuEntries} gateway={gateway} contact={contact} owner={owner} artifact={artifact} inTab />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}

/** The page works without the site until you answer. */
function SiteAsked({ name, owner, site, answer }: { name: string; owner: ArtifactOwner; site: ArtifactSite; answer: (allowed: boolean) => void }) {
  return (
    <div role="group" aria-label={pageWords.askSite(name, site.host)} className="m-3.5 mb-0 flex shrink-0 flex-col gap-3.5 rounded-[20px] border border-border bg-surface p-[18px] shadow-float">
      <div className="flex gap-3">
        <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] bg-needs-you-fill text-needs-you-ink">
          <Globe aria-hidden="true" className="size-[19px]" strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h3 className="m-0 text-[15px] font-semibold break-words text-ink">{pageWords.askSite(name, site.host)}</h3>
          <p className="m-0 mt-1 text-[13px] text-pretty text-secondary-ink">{pageWords.siteNote(owner.name, site.why)}</p>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={() => answer(false)}>
          {artifactWords.dontAllow}
        </Button>
        <Button type="button" size="sm" className="rounded-full px-3.5" onClick={() => answer(true)}>
          {artifactWords.allow}
        </Button>
      </div>
    </div>
  )
}

/** Over the page, which may draw something after all. */
function Broken({ gateway, contact, owner, bot, page, artifact }: BarProps) {
  const navigation = useShellNavigation()
  const isAsked = bot.isAskedToFix(artifact.id)
  return (
    <Said icon={Wrench} title={pageWords.broken(artifact.name)} text={pageWords.brokenNote(owner.name)}>
      <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={() => page.retry()}>
        {artifactWords.tryAgain}
      </Button>
      <Button type="button" size="sm" className="rounded-full px-3.5" disabled={isAsked} onClick={() => askToFix(gateway, contact, owner, navigation, artifact, page.failure)}>
        {isAsked ? pageWords.askedToFix(owner.name) : pageWords.askToFix(owner.name)}
      </Button>
    </Said>
  )
}

/** What the tab says while there's no page to run. */
function Instead({ gateway, contact, tab, owner, page, name }: { gateway: GatewayModel; contact: Contact; tab: Tab; owner: ArtifactOwner; page: ArtifactPage; name: string }) {
  const { phase } = page
  const plugin = useModel(gateway.plugin)
  switch (phase.kind) {
    case 'loading':
      return (
        <div role="status" aria-label={`Loading ${name}`} className="late-in flex h-full items-center justify-center">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-secondary-ink" />
        </div>
      )
    case 'making':
      return <Said icon={LoaderCircle} spins title={pageWords.making(owner.name)} text={artifactWords.makingNote} />
    case 'gone':
      return (
        <Said icon={Trash2} title={pageWords.gone(name)}>
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={() => (isOwnWindow() ? window.close() : panesOf(gateway).close(contact.id, tabKey(tab)))}>
            {artifactWords.closeTab}
          </Button>
        </Said>
      )
    case 'offline':
      return <Said icon={WifiOff} text={artifactWords.offline} />
    case 'unsupported':
      return <Said icon={CircleAlert} text={plugin.isInstalled ? artifactWords.oldPlugin : artifactWords.noPlugin} />
    case 'failed':
      return (
        <Said icon={CircleAlert} title={pageWords.failed(name)} text={phase.reason}>
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={() => page.retry()}>
            {artifactWords.tryAgain}
          </Button>
        </Said>
      )
    default:
      return null
  }
}

function Said({ icon: Icon, spins = false, title, text, children }: { icon: LucideIcon; spins?: boolean; title?: string; text?: string; children?: ReactNode }) {
  return (
    <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-pane px-10 text-center">
      <Icon aria-hidden="true" className={cn('size-7 text-secondary-ink', spins && 'animate-spin')} strokeWidth={1.6} />
      {title !== undefined && <h3 className="m-0 mt-1 text-[16px] font-semibold text-ink">{title}</h3>}
      {text !== undefined && <p className="m-0 max-w-[340px] text-[13.5px] text-pretty text-secondary-ink">{text}</p>}
      {children && <div className="mt-2.5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}
