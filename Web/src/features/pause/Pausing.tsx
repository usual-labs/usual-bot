/**
 * Port of UsualUI/Contacts/BotPausing.swift and Settings/PauseAllSection.swift: Pause and Resume,
 * for one Bot or every Bot (`model/bots/pausing.ts`). Pause or Resume on a Bot's sidebar menu, a
 * bar above a paused Bot's message box, Pause Every Bot and Resume All in the sidebar's filter menu
 * and in Settings › General, with each paused Bot and its own Resume.
 */
import { CirclePause, CirclePlay, LoaderCircle } from 'lucide-react'
import { announce } from '@/components/announce'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import type { MenuEntry } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { registerAboveComposer } from '@/features/composer/accessories'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsSection } from '@/features/settings/parts'
import { pausesOf } from '@/model/bots/pauses'
import { everyBotPaused, pauseBot, pauseEveryBot, pausableBots, pausedBotCount, pausingUnavailable, resumeBot, resumeEveryBot } from '@/model/bots/pausing'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** What a pause does and doesn't hold, said wherever you pause: in the Simple view, one line. */
export function pauseExplanation(advanced: boolean): string {
  if (!advanced) return 'Stops what it’s doing and its routines until you resume it. Messages still reach it.'
  return 'Pausing stops what it’s doing (its reply, helpers and background commands) and turns its routines off until you resume it. Messages still reach it, from here and from messaging apps, and it answers them. To hold everything on the gateway, send /pause in any chat.'
}

const startOfDay = (time: number) => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** "Paused since 9:12 AM", "Paused since yesterday, 9:12 AM" or a date further off. */
export function pausedSince(since: number, now = Date.now(), locale?: string): string {
  const time = new Date(since).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((startOfDay(now) - startOfDay(since)) / 86_400_000)
  if (days <= 0) return `Paused since ${time}`
  if (days === 1) return `Paused since yesterday, ${time}`
  return `Paused since ${new Date(since).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${time}`
}

/** What Resume puts back. */
export function heldWords(count: number): string {
  if (count === 0) return 'None of its routines were on, so Resume turns none on.'
  if (count === 1) return 'Resume turns back on the routine the pause turned off. Ones that were off stay off.'
  return `Resume turns back on the ${count} routines the pause turned off. Ones that were off stay off.`
}

/** Pauses or resumes, and says how it went. */
export function togglePause(gateway: GatewayModel, contact: Contact) {
  const pauses = pausesOf(gateway)
  const resuming = pauses.isPaused(contact.id)
  void (resuming ? resumeBot(gateway, contact) : pauseBot(gateway, contact)).then(() => {
    const done = resuming ? !pauses.isPaused(contact.id) : pauses.isPaused(contact.id)
    announce(done ? `${contact.name} ${resuming ? 'resumed' : 'paused'}` : (pauses.problem(contact.id) ?? 'That didn’t work'))
  })
}

/** Pause Every Bot or Resume All, and says it's done. */
export function pauseAll(gateway: GatewayModel, resuming: boolean) {
  void (resuming ? resumeEveryBot(gateway) : pauseEveryBot(gateway)).then(() => announce(resuming ? 'Paused Bots resumed' : 'Every Bot paused'))
}

/** Pause or Resume for a Bot's menu. */
export function pauseMenuEntries(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  if (contact.kind !== 'agent') return []
  const pauses = pausesOf(gateway)
  const disabled = pausingUnavailable(gateway) !== null || pauses.isBusy(contact.id)
  return pauses.isPaused(contact.id)
    ? [{ kind: 'item', label: 'Resume', icon: CirclePlay, disabled, onSelect: () => togglePause(gateway, contact) }]
    : [{ kind: 'item', label: 'Pause', icon: CirclePause, disabled, onSelect: () => togglePause(gateway, contact) }]
}

/** Pause Every Bot while any Bot runs, and Resume All while any is paused. */
export function pauseAllEntries(gateway: GatewayModel): MenuEntry[] {
  const pauses = pausesOf(gateway)
  const disabled = pausingUnavailable(gateway) !== null || pauses.busy.size > 0
  const paused = pausedBotCount(gateway)
  const entries: MenuEntry[] = []
  if (pausableBots(gateway).length && !everyBotPaused(gateway)) entries.push({ kind: 'item', label: 'Pause Every Bot', icon: CirclePause, disabled, onSelect: () => pauseAll(gateway, false) })
  if (paused > 0) entries.push({ kind: 'item', label: `Resume All (${paused})`, icon: CirclePlay, disabled, onSelect: () => pauseAll(gateway, true) })
  return entries
}

/** Above a paused Bot's message box: that it's paused, what that means for a message, and Resume. */
function PausedBar({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const pauses = useModel(pausesOf(gateway))
  if (!pauses.isPaused(contact.id)) return null
  const problem = pauses.problem(contact.id)
  return (
    <div role="status" className="flex flex-col gap-1 rounded-[18px] border border-border bg-floating py-2 pr-2.5 pl-3.5 shadow-float">
      <div className="flex items-baseline gap-2">
        <CirclePause className="size-3 shrink-0 translate-y-0.5 text-secondary-ink" aria-hidden="true" />
        <p className="line-clamp-2 flex-1 text-[12.5px] text-ink">{contact.name} is paused. Its routines are off; what you send still reaches it.</p>
        {pauses.isBusy(contact.id) ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-label="Resuming" />
        ) : (
          <button
            type="button"
            disabled={pausingUnavailable(gateway) !== null}
            onClick={() => togglePause(gateway, contact)}
            aria-label={`Resume ${contact.name}`}
            className="cursor-pointer rounded-md px-1 text-[12.5px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50"
          >
            Resume
          </button>
        )}
      </div>
      {problem && <p className="pl-5 text-[12px] text-danger">{problem}</p>}
    </div>
  )
}

// The first of the bars features add, under the box's connection and plan-limit strips: near where Composer.swift has it.
registerAboveComposer({
  id: 'paused',
  order: 5,
  shows: ({ gateway, contact }) => pausesOf(gateway).isPaused(contact.id),
  render: ({ gateway, contact }) => <PausedBar gateway={gateway} contact={contact} />
})

/** Settings › General: Pause Every Bot or Resume All, and each paused Bot with its own Resume. */
export function PauseAllSection({ gateway }: { gateway: GatewayModel }) {
  const pauses = useModel(pausesOf(gateway))
  const advanced = useChatPreferences().advancedView
  const unavailable = pausingUnavailable(gateway)
  const paused = pausableBots(gateway)
    .filter((bot) => pauses.isPaused(bot.id))
    .sort((lhs, rhs) => lhs.name.localeCompare(rhs.name))
  const all = pauseAllEntries(gateway)
  if (!pausableBots(gateway).length) return null
  return (
    <SettingsSection
      title="Pause"
      footer={
        <div className="flex flex-col gap-1">
          {unavailable && <p>{unavailable}</p>}
          <p>{pauseExplanation(advanced)}</p>
          <p>Once every Bot is paused, Pause Every Bot also stops new helpers from starting anywhere on the gateway, until you resume a Bot or the gateway restarts.</p>
        </div>
      }
    >
      {paused.map((bot) => {
        const pause = pauses.pause(bot.id)
        const problem = pauses.problem(bot.id)
        return (
          <div key={bot.id} className="flex min-h-11 items-center gap-2.5 px-3.5 py-2 text-[14px] text-ink">
            <ContactAvatar contact={{ ...bot, activity: 'idle' }} members={[]} size={26} showsStatus={false} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{bot.name}</span>
              {pause && <span className="text-[12px] text-secondary-ink">{pausedSince(pause.since)}</span>}
              {problem && <span className="text-[12px] text-danger">{problem}</span>}
            </span>
            {pauses.isBusy(bot.id) ? (
              <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-label="Working" />
            ) : (
              <Button variant="ghost" size="sm" disabled={unavailable !== null} aria-label={`Resume ${bot.name}`} onClick={() => togglePause(gateway, bot)}>
                Resume
              </Button>
            )}
          </div>
        )
      })}
      {all.map((entry) =>
        entry.kind === 'item' ? (
          <button
            key={entry.label}
            type="button"
            disabled={entry.disabled}
            onClick={entry.onSelect}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50"
          >
            {entry.icon && <entry.icon className="size-4 text-secondary-ink" aria-hidden="true" />}
            {entry.label}
          </button>
        ) : null
      )}
      {pauses.busy.size > 0 && (
        <p role="status" className="flex items-center gap-2 px-3.5 py-2 text-[13px] text-secondary-ink">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Working on it…
        </p>
      )}
    </SettingsSection>
  )
}
