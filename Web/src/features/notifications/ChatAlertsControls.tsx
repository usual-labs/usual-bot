/**
 * Port of UsualUI/Settings/ChatAlertsControls.swift: a chat's or room's notification level and
 * mute (`ChatAlerts`). A section in the Bot's profile and the room's details, a Notifications submenu on its sidebar row and in its chat's menus, a list in Settings ›
 * Notifications, and the row's muted mark. Muting silences notifications and leaves the chat in
 * the list; snoozing, on the row's menu too, hides it for a while.
 */
import { Bell, BellOff, ChevronsUpDown } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { separator } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { SettingsSection } from '@/features/settings/parts'
import { describeError } from '@/gateway/errors'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf, type ChatAlertRules } from '@/model/notifications/alertRules'
import { type AlertLevel, alertLevels, alertsSummary, isMuted, levelExplanation, levelTitle, muteLengths, muteTitle } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { thisDevice } from '@/lib/desktop'

/** Why the controls are off now; `null` when they can change. */
function lockedReason(gateway: GatewayModel, rules: ChatAlertRules): string | null {
  if (!rules.isSettled || (rules.onGateway && !gateway.isDemo && !gateway.onlineLink)) return 'Connect to your gateway to change this'
  return null
}

/** A menu has nowhere to show a problem, so it's said aloud and the menu stays as it was. */
function save(change: Promise<void>) {
  change.catch((error: unknown) => announce(`Couldn’t change notifications. ${describeError(error)}`))
}

/** Notifications, as a submenu of a row's menu: the level with a tick, then Mute or Unmute, and what holds now. */
export function alertMenuEntries(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  const rules = alertsOf(gateway)
  const alerts = rules.alerts(contact.id)
  const locked = lockedReason(gateway, rules)
  const entries: MenuEntry[] = []
  const summary = alertsSummary(alerts)
  if (summary) entries.push({ kind: 'note', label: summary })
  for (const level of alertLevels) {
    entries.push({
      kind: 'item',
      label: levelTitle(level),
      checked: alerts.level === level,
      disabled: locked !== null,
      onSelect: () => save(rules.setLevel(contact.id, level))
    })
  }
  entries.push(separator)
  if (isMuted(alerts)) {
    entries.push({ kind: 'item', label: 'Unmute', icon: Bell, disabled: locked !== null, onSelect: () => save(rules.mute(contact.id, null)) })
  } else {
    entries.push({
      kind: 'sub',
      label: 'Mute',
      icon: BellOff,
      disabled: locked !== null,
      entries: muteLengths.map((length): MenuEntry => ({ kind: 'item', label: muteTitle(length), onSelect: () => save(rules.mute(contact.id, length)) }))
    })
  }
  if (locked) entries.push({ kind: 'note', label: locked })
  else if (!rules.onGateway) entries.push({ kind: 'note', label: thisDevice ? `On ${thisDevice} only` : 'In this browser only' })
  return [{ kind: 'sub', label: 'Notifications', icon: rules.isQuiet(contact.id) ? BellOff : Bell, entries }]
}

/** The sidebar row's mark for a chat whose notifications are muted or turned down. */
export function MutedMark({ gateway, contact, className }: { gateway: GatewayModel; contact: Contact; className?: string }) {
  const rules = useModel(alertsOf(gateway))
  if (!rules.isQuiet(contact.id)) return null
  return <BellOff aria-hidden="true" className={className ?? 'size-3 shrink-0 text-secondary-ink/75'} />
}

/** Words for VoiceOver's row label: ", notifications muted". */
export function mutedSpeech(gateway: GatewayModel, contact: Contact): string | null {
  return alertsOf(gateway).isQuiet(contact.id) ? 'Notifications muted' : null
}

/** `now` once a minute, so a mute's time left keeps up. */
function useMinutes() {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
}

/** The section in a Bot's profile and a room's details: the level, the mute and what's left of it, and whether it reaches every device. */
export function ChatAlertsSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const rules = useModel(alertsOf(gateway))
  useModel(gateway.plugin)
  useMinutes()
  const id = useId()
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const alerts = rules.alerts(contact.id)
  const locked = lockedReason(gateway, rules)
  const off = locked !== null || saving
  const change = (promise: Promise<void>) => {
    setProblem(null)
    setSaving(true)
    promise.catch((error: unknown) => setProblem(`Couldn’t change notifications. ${describeError(error)}`)).finally(() => setSaving(false))
  }
  const row = 'flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px] text-ink'
  return (
    <ProfileSection
      title="Notifications"
      footer={
        <>
          {levelExplanation(alerts.level)} {locked ? `${locked}.` : (rules.hereOnly(gateway.plugin) ?? 'The same on all your devices.')}
        </>
      }
    >
      <div className={row}>
        <span id={id} className="flex-1">
          Notify Me
        </span>
        <LevelSelect labelledBy={id} level={alerts.level} disabled={off} onChange={(level) => change(rules.setLevel(contact.id, level))} />
      </div>
      {isMuted(alerts) ? (
        <div className={row}>
          <BellOff aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
          <span className="min-w-0 flex-1 truncate">{alertsSummary(alerts)}</span>
          <Button variant="ghost" size="sm" disabled={off} onClick={() => change(rules.mute(contact.id, null))}>
            Unmute
          </Button>
        </div>
      ) : (
        <div className={row}>
          <span className="flex-1">Mute</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" disabled={off} aria-label="Mute, off">
                Off
                <ChevronsUpDown aria-hidden="true" className="size-3.5 text-secondary-ink" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-floating shadow-float">
              {muteLengths.map((length) => (
                <DropdownMenuItem key={length} onSelect={() => change(rules.mute(contact.id, length))}>
                  {muteTitle(length)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {problem && <ProfileNote tone="danger">{problem}</ProfileNote>}
    </ProfileSection>
  )
}

function LevelSelect({ labelledBy, level, disabled, onChange }: { labelledBy: string; level: AlertLevel; disabled: boolean; onChange: (level: AlertLevel) => void }) {
  return (
    <Select value={level} onValueChange={(value) => onChange(value as AlertLevel)} disabled={disabled}>
      <SelectTrigger size="sm" aria-labelledby={labelledBy} className="max-w-[60%] border-none bg-transparent shadow-none hover:bg-selection">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {alertLevels.map((each) => (
          <SelectItem key={each} value={each}>
            {levelTitle(each)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Settings › Notifications: each Bot's and room's level, and its mute, in place of the old per-browser switches. */
export function ChatAlertsSettings({ gateway }: { gateway: GatewayModel }) {
  const rules = useModel(alertsOf(gateway))
  const [problem, setProblem] = useState<string | null>(null)
  useMinutes()
  const contacts: Contact[] = [...gateway.contacts].sort(rosterOrder)
  const bots = contacts.filter((contact) => contact.kind === 'agent')
  const rooms = contacts.filter((contact) => contact.kind === 'room')
  if (!bots.length && !rooms.length) return null
  const locked = lockedReason(gateway, rules)
  const change = (promise: Promise<void>) => {
    setProblem(null)
    promise.catch((error: unknown) => setProblem(`Couldn’t change notifications. ${describeError(error)}`))
  }
  return (
    <SettingsSection
      title="Bots and rooms"
      footer={
        <div className="flex flex-col gap-1">
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <p>
            {levelExplanation('needs_you')} {locked ? `${locked}.` : (rules.hereOnly(gateway.plugin) ?? 'The same on all your devices.')}
          </p>
        </div>
      }
    >
      {[...bots, ...rooms].map((contact) => (
        <ChatAlertsRow key={contact.id} contact={contact} rules={rules} disabled={locked !== null} onChange={change} />
      ))}
    </SettingsSection>
  )
}

function ChatAlertsRow({ contact, rules, disabled, onChange }: { contact: Contact; rules: ChatAlertRules; disabled: boolean; onChange: (change: Promise<void>) => void }) {
  const id = useId()
  const alerts = rules.alerts(contact.id)
  const muted = isMuted(alerts)
  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px] text-ink">
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={id} className="truncate">
          {contact.kind === 'room' ? `${contact.name} (room)` : contact.name}
        </span>
        {muted && <span className="truncate text-[12px] text-secondary-ink">{alertsSummary(alerts)}</span>}
      </span>
      {muted && (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(rules.mute(contact.id, null))}>
          Unmute
        </Button>
      )}
      <LevelSelect labelledBy={id} level={alerts.level} disabled={disabled} onChange={(level) => onChange(rules.setLevel(contact.id, level))} />
    </div>
  )
}
