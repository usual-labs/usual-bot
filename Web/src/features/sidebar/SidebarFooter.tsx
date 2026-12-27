/**
 * Port of UsualUI/Contacts/SidebarFooter.swift, FooterMenu.swift and NeedsYouList.swift: the wide
 * page's sidebar foot. The connection in a capsule, which opens a menu, and a round button listing
 * what needs you, with its count. The rail keeps only the round button. Usual Bot Desktop's menu bar
 * has Library and Plugins; a browser has none, so its menu has them too.
 */
import { AlertTriangle, CircleArrowDown, Clock, Copy, Globe, LibraryBig, ListChecks, type LucideIcon, MessageSquareWarning, Puzzle, RotateCw, Server, Settings } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { announce } from '@/components/announce'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { draftForMainBot } from '@/features/askHermes/draftForMainBot'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { openLibrary } from '@/features/library/LibraryView'
import { reportProblem } from '@/features/report/reportRequests'
import { useRestartQuestion } from '@/features/settings/gateway/RestartHermes'
import { updatesWaiting } from '@/features/settings/gateway/WorthDoingRow'
import { isAppleKeyboard, shortcutLabels, type ShortcutId, shortcuts } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { gatewayName, linkDotClass, NewsDot } from '@/features/sidebar/GatewayStatusButton'
import { linkStatusText } from '@/gateway/linkStatus'
import { isDesktop } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import type { AppModel } from '@/model/AppModel'
import { type GatewayCheckup, gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { browserIsOff, isSetUp, type NeedsYouItem, needsYouItems, needsYouMessage, needsYouSpeech, needsYouTitle } from '@/model/checkup/needsYou'
import { restartOwedLine } from '@/model/checkup/restartWords'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { connectionCode } from '@/model/report/errorCode'
import { routineInbox } from '@/model/routines/inbox'
import { mediaHub } from '@/model/screen/mediaHub'

/** Off the sidebar's own surface, a hairline round it. */
const panelLook = 'rounded-[10px] bg-floating px-1 py-1.5 shadow-float ring-1 ring-border'
const rowLook = 'min-h-[30px] gap-0 rounded-md py-0 pr-[7px] pl-1.5 text-[13px]'

export function SidebarFooter({ app, gateway, compact, width }: { app: AppModel; gateway: GatewayModel; compact: boolean; width: number }) {
  return (
    <div className="flex items-center gap-2">
      {!compact && <ConnectionCapsule app={app} gateway={gateway} />}
      <NeedsYouButton app={app} gateway={gateway} compact={compact} width={width} />
    </div>
  )
}

/** A row's columns: the icon, the words, and what's grey at the end. */
function Row({ icon: Icon, children, detail }: { icon: LucideIcon; children: ReactNode; detail?: ReactNode }) {
  return (
    <>
      <span className="flex w-6 shrink-0 justify-center">
        <Icon className="size-[14px] text-secondary-ink" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 pl-0.5">{children}</span>
      {detail && <span className="shrink-0 pl-2 text-secondary-ink">{detail}</span>}
    </>
  )
}

/** The Inbox's count, in a line of words. */
function Unread({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span aria-hidden="true" className={cn('inline-flex h-[15px] min-w-[15px] shrink-0 items-center justify-center rounded-full bg-new-line px-1 text-[10px] font-semibold text-on-color tabular-nums', className)}>
      {count > 99 ? '99+' : count}
    </span>
  )
}

// MARK: The connection

function ConnectionCapsule({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
  const navigation = useShellNavigation()
  const shell = useShell()
  const unread = useModel(routineInbox(gateway)).unreadCount
  const state = gateway.linkState
  const name = gatewayName(app.activeGateway ?? gateway.summary)
  const hasNews = app.gatewaysWithNews.size > 0
  const label = state.kind === 'online' ? name : state.kind === 'connecting' ? 'Connecting…' : 'Offline, retrying…'
  const status = linkStatusText(state)
  const code = state.kind === 'offline' && gateway.link ? connectionCode(gateway.link.lastClose ?? null, gateway.link.hasNetwork) : null
  const keys = (id: ShortcutId) => <span aria-hidden="true">{shortcutLabels(shortcuts[id], isAppleKeyboard())[0]}</span>
  const needsUpdate = gateway.plugin.needsUpdate
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Gateway ${name}, ${status}`}
          aria-description={[unread > 0 ? `${unread} unread in the Inbox` : '', hasNews ? 'New notifications on your other gateway' : ''].filter(Boolean).join(', ') || undefined}
          className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full bg-floating px-3.5 text-[12.5px] text-secondary-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', linkDotClass(state))} />
          <span className="truncate">{label}</span>
          {hasNews && <NewsDot />}
          <Unread count={unread} className="ml-auto" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className={cn(panelLook, 'w-(--radix-dropdown-menu-trigger-width) min-w-0')}>
        <div role="group" aria-label={`Gateway ${name}, ${status}`} className="flex min-h-[34px] flex-wrap items-center gap-x-2 py-1.5 pr-[7px] pl-1.5 text-[13px]">
          <span className="flex w-4 shrink-0 justify-center pl-1">
            <span aria-hidden="true" className={cn('size-2 rounded-full', linkDotClass(state))} />
          </span>
          <span className="mr-auto min-w-0 text-ink [overflow-wrap:anywhere]">{name}</span>
          {/* Beside the name where both fit, otherwise under it. */}
          <span className="pl-6 text-secondary-ink">{[status, code].filter(Boolean).join(' ')}</span>
        </div>
        {code && (
          <>
            <DropdownMenuItem className={rowLook} onSelect={() => void navigator.clipboard?.writeText(code).then(() => announce('Copied'))}>
              <Row icon={Copy}>Copy Error Code</Row>
            </DropdownMenuItem>
            <DropdownMenuItem className={rowLook} onSelect={() => reportProblem(code)}>
              <Row icon={MessageSquareWarning}>Report a Problem</Row>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem className={rowLook} onSelect={() => navigation.openSettings('gateway')}>
          <Row icon={Server} detail={hasNews && <NewsDot />}>
            Gateways
          </Row>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!isDesktop && (
          <>
            <DropdownMenuItem className={rowLook} onSelect={() => openLibrary(shell, gateway)}>
              <Row icon={LibraryBig} detail={keys('library')}>
                Library
              </Row>
            </DropdownMenuItem>
            <DropdownMenuItem className={rowLook} aria-description={needsUpdate ? 'Update available' : undefined} onSelect={() => navigation.openSettings('plugins')}>
              <Row icon={Puzzle}>Plugins</Row>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem className={rowLook} aria-label="Routines" aria-description={unread > 0 ? `${unread} unread in the Inbox` : undefined} onSelect={() => navigation.openRoutines()}>
          <Row icon={Clock} detail={isDesktop && keys('routines')}>
            Routines
            <Unread count={unread} className="ml-1.5" />
          </Row>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={rowLook} onSelect={() => navigation.openSettings()}>
          <Row icon={Settings} detail={keys('settings')}>
            Settings
          </Row>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// MARK: What needs you

const icons: Record<NeedsYouItem['kind'], LucideIcon> = {
  hermesUpdate: CircleArrowDown,
  pluginMissing: Puzzle,
  pluginBroken: Puzzle,
  usualPluginUpdate: Puzzle,
  pluginUpdates: Puzzle,
  pluginRestart: RotateCw,
  configProblems: AlertTriangle,
  browser: Globe
}

/** The row's button. Each puts a message in the main Bot's box, except Restart, which asks first (Show, where Hermes can't be restarted from here, opens Settings › Gateway, which says so). */
export function needsYouVerb(item: NeedsYouItem, checkup: Pick<GatewayCheckup, 'canRestart'>, pluginUpdates: number): string {
  switch (item.kind) {
    case 'pluginMissing':
    case 'pluginBroken':
    case 'configProblems':
      return 'Fix'
    case 'pluginUpdates':
      return pluginUpdates > 0 ? 'Update' : 'Fix'
    case 'pluginRestart':
      return checkup.canRestart ? 'Restart' : 'Show'
    case 'browser':
      return 'Set up'
    default:
      return 'Update'
  }
}

function NeedsYouButton({ app, gateway, compact, width }: { app: AppModel; gateway: GatewayModel; compact: boolean; width: number }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const restart = useRestartQuestion(checkup)
  // The menu's own tooltip mustn't come back over what the press opened.
  const pressed = useRef(false)
  const count = checkup.worthDoingCount
  return (
    <>
      <DropdownMenu onOpenChange={(open) => open && void checkup.refreshPluginHealthIfDue()}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Needs you"
                aria-description={String(count)}
                className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-floating text-secondary-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-selection"
              >
                <ListChecks className="size-4" aria-hidden="true" />
                {count > 0 && (
                  <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-update-dot px-[3px] text-[10px] font-semibold text-[#111] tabular-nums">
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top">Needs You</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side={compact ? 'right' : 'top'}
          align="end"
          // Past the rail's edge, over the chat.
          sideOffset={compact ? (width - 36) / 2 + 8 : 10}
          className={cn(panelLook, 'min-w-0')}
          style={{ width: compact ? 260 : width - 20 }}
          onCloseAutoFocus={(event) => {
            if (pressed.current) event.preventDefault()
            pressed.current = false
          }}
        >
          <NeedsYouRows app={app} gateway={gateway} checkup={checkup} restart={restart.ask} onPress={() => (pressed.current = true)} />
        </DropdownMenuContent>
      </DropdownMenu>
      {restart.question}
    </>
  )
}

function NeedsYouRows({ app, gateway, checkup, restart, onPress }: { app: AppModel; gateway: GatewayModel; checkup: GatewayCheckup; restart: () => void; onPress: () => void }) {
  const navigation = useShellNavigation()
  // From what Bots already said: opening the list asks none of them.
  const browsers = gateway.contacts.filter((contact) => contact.kind === 'agent').map((contact) => mediaHub(app).browser(gateway, contact))
  const items = needsYouItems(
    checkup,
    browserIsOff(
      browsers.map((browser) => browser.hasPlugin),
      browsers.map((browser) => browser.isAvailable)
    )
  )
  const bot = (profile: string) => checkup.botName(profile)
  const updates = updatesWaiting(checkup)
  const press = (item: NeedsYouItem) => {
    onPress()
    if (item.kind === 'pluginRestart') return checkup.canRestart ? restart() : navigation.openSettings('gateway')
    const message = needsYouMessage(item, checkup, hasSecretTool(gateway.plugin))
    if (message !== null) draftForMainBot(gateway, message)
  }
  if (items.length === 0) return <p className="px-2 py-2 text-[13px] text-secondary-ink">{checkup.isOnline ? 'Nothing needs you.' : 'Can’t check Hermes while it’s offline.'}</p>
  const row = (item: NeedsYouItem) => {
    const verb = needsYouVerb(item, checkup, updates)
    return (
      <DropdownMenuItem
        key={item.kind}
        className={cn(rowLook, 'min-h-[34px]')}
        aria-label={needsYouSpeech(item, bot, updates)}
        aria-description={item.kind === 'pluginRestart' ? restartOwedLine(checkup) : 'Puts a message for your main Bot in its message box, for you to send'}
        onSelect={() => press(item)}
      >
        <Row
          icon={icons[item.kind]}
          detail={isSetUp(item) ? <span className="flex w-[71px] justify-center">{verb}</span> : <span className="flex h-[22px] w-[71px] items-center justify-center rounded-md border border-border bg-bubble text-ink">{verb}</span>}
        >
          <span className="line-clamp-2 py-1 text-ink">{needsYouTitle(item, bot, updates)}</span>
        </Row>
      </DropdownMenuItem>
    )
  }
  const worth = items.filter((item) => !isSetUp(item))
  const setUp = items.filter(isSetUp)
  return (
    <>
      {worth.map(row)}
      {worth.length > 0 && setUp.length > 0 && <DropdownMenuSeparator />}
      {setUp.map(row)}
    </>
  )
}
