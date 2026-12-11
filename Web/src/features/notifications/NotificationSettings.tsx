/**
 * Port of UsualUI/Settings/NotificationSettings.swift and PushSection.swift: what alerts you, this
 * browser with the gateway's plugin (Web Push), and the Bots and rooms it hears from.
 *
 * Browsers differ from the Mac in where they can be reached: only over https or on localhost, on
 * iPhone and iPad only from the Home Screen, and only with a plugin new enough to send Web Push.
 * Each case says so, and what to do.
 */
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { useShellNavigation } from '@/features/shell/navigation'
import { SettingsActions, SettingsNote, SettingsSection, SettingsToggle, SettingsValue } from '@/features/settings/parts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Contact, rosterOrder } from '@/model/contact'
import { notificationCenter } from '@/model/notifications/center'
import type { NotificationChoices } from '@/model/notifications/choices'
import type { PushDevice } from '@/model/notifications/PushDevice'
import { webPushSince } from '@/model/notifications/PushDevice'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

export function NotificationSettings() {
  const app = useApp()
  const gateway = useActiveGateway()
  const center = useModel(notificationCenter(app))
  const choices = useModel(center.choices)
  const device = useModel(center.device)
  const blocked = device?.permission === 'denied'

  return (
    <div className="flex flex-col gap-6">
      {blocked && (
        <SettingsSection title="Notifications are off">
          <SettingsNote tone="ink" role="alert">
            Notifications are blocked for this site. Allow them in your browser’s settings for this site (the icon beside the address), or none of the alerts below can appear outside this tab.
          </SettingsNote>
        </SettingsSection>
      )}
      <AlertsSection choices={choices} />
      {gateway && device && <PushSection gateway={gateway} device={device} choices={choices} />}
      {gateway && <MutedSection gateway={gateway} device={device} choices={choices} />}
      <SettingsSection title="Browser permission">
        <SettingsValue label="Notifications">{permissionLabel(device)}</SettingsValue>
      </SettingsSection>
      <p className="px-1 text-[12px] leading-snug text-secondary-ink">Your browser’s and your system’s notification settings, and Focus, can also silence alerts.</p>
    </div>
  )
}

function permissionLabel(device: PushDevice | null): string {
  if (!device || device.permission === 'unsupported') return 'Not available here'
  if (device.permission === 'granted') return 'Allowed'
  if (device.permission === 'denied') return 'Blocked in this browser'
  return 'Not asked yet'
}

function AlertsSection({ choices }: { choices: NotificationChoices }) {
  const any = choices.anyEnabled
  return (
    <SettingsSection
      title="Alerts"
      footer="Alerts appear unless you’re reading that chat. While Usual Bot is in front, they show inside the page. Hiding previews keeps what Bots say and ask for out of new notifications."
    >
      <SettingsToggle label="Messages and replies" checked={choices.get('messages')} onChange={(on) => choices.set('messages', on)} />
      <SettingsToggle label="When a Bot needs you" checked={choices.get('needsYou')} onChange={(on) => choices.set('needsYou', on)} />
      <SettingsToggle label="Background task completions" checked={choices.get('tasks')} onChange={(on) => choices.set('tasks', on)} />
      <SettingsToggle label="Play a sound" checked={choices.get('sound')} onChange={(on) => choices.set('sound', on)} disabled={!any} />
      <SettingsToggle label="Show previews" checked={choices.get('previews')} onChange={(on) => choices.set('previews', on)} disabled={!any} />
    </SettingsSection>
  )
}

/** This browser with the gateway's plugin: whether it can be reached, and what's left to do if not. */
function PushSection({ gateway, device, choices }: { gateway: GatewayModel; device: PushDevice; choices: NotificationChoices }) {
  const navigation = useShellNavigation()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setResult(null)
    setProblem(null)
    try {
      await action()
    } catch (error) {
      setProblem(describeError(error))
    } finally {
      setBusy(false)
    }
  }
  const sendTest = () =>
    run(async () => {
      await device.sendTest()
      setResult('Sent. It should arrive in a moment.')
      // The demo has no gateway to push from: show what an alert looks like here instead.
      if (device.isDemo) toast('Usual Bot', { description: 'Notifications work in this browser.' })
    })
  const pluginButton = (label: string) => (
    <SettingsActions>
      <Button type="button" size="sm" onClick={() => navigation.openSettings('plugins')}>
        {label}
      </Button>
    </SettingsActions>
  )

  let body: ReactNode
  switch (device.status) {
    case 'checking':
      body = <Checking text="Checking your gateway…" />
      break
    case 'noPlugin':
      body = (
        <>
          <SettingsNote tone="ink">Your gateway doesn’t have the Usual Bot plugin yet. It’s what sends notifications to this browser while Usual Bot is closed.</SettingsNote>
          {pluginButton('Install the Plugin…')}
        </>
      )
      break
    case 'oldPlugin':
      body = (
        <>
          <SettingsNote tone="ink">{`Your gateway’s Usual Bot plugin is older than ${webPushSince}, the first to send notifications to browsers. Update it to get them here while Usual Bot is closed.`}</SettingsNote>
          {pluginButton('Update the Plugin…')}
        </>
      )
      break
    case 'failed':
      body = (
        <>
          <SettingsNote tone="danger" role="alert">
            {device.problem ?? 'Couldn’t read your gateway’s plugin.'}
          </SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" disabled={!gateway.http} onClick={() => gateway.http && void gateway.plugin.refresh(gateway.http)}>
              Try Again
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'off':
      body = (
        <>
          <SettingsNote>Notifications from this gateway are off in this browser. Turn them on in its Connection settings.</SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" onClick={() => navigation.openSettings('connection')}>
              Connection Settings
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'unavailable':
      body = <SettingsNote tone="ink">{unavailableWords(device)}</SettingsNote>
      break
    case 'askPermission':
      body = (
        <>
          <SettingsNote tone="ink">Get notifications in this browser even when Usual Bot isn’t open. Your browser asks you to allow them first.</SettingsNote>
          <SettingsActions>
            <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => device.enable())}>
              Turn On Notifications
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'blocked':
      body = <SettingsNote tone="ink">Notifications are blocked for this site. Allow them in your browser’s settings for this site, then come back to this page.</SettingsNote>
      break
    case 'adding':
      body = <Checking text="Adding this browser to your gateway…" />
      break
    case 'notAdded':
      body = (
        <>
          <SettingsNote tone="danger" role="alert">
            {device.problem ?? 'Couldn’t add this browser to your gateway.'}
          </SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run(() => device.refresh())}>
              Try Again
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'connected':
      body = (
        <>
          <SettingsValue label="Status">Gets notifications</SettingsValue>
          <SettingsToggle
            label="Always notify this browser"
            checked={choices.get('always')}
            onChange={(on) => choices.set('always', on)}
            note="Off, this browser is notified while you use it, or when no Mac or iPhone is signed up to this gateway, so you don’t hear everything twice. On, it’s notified like your other devices, even with no Usual Bot tab open."
          />
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void sendTest()}>
              {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
              Send Test
            </Button>
          </SettingsActions>
        </>
      )
      break
  }

  return (
    <SettingsSection
      title="This browser"
      footer="Reach this browser even when Usual Bot isn’t open. Your gateway encrypts each notification for this browser alone and sends it through the browser’s own push service, which can’t read it."
    >
      {body}
      {result && (
        <SettingsNote role="status">
          {result}
        </SettingsNote>
      )}
      {problem && (
        <SettingsNote tone="danger" role="alert">
          {problem}
        </SettingsNote>
      )}
    </SettingsSection>
  )
}

/** Why this browser can't take Web Push here, and what to do. */
export function unavailableWords(device: Pick<PushDevice, 'support'>): string {
  if (device.support === 'insecure') {
    return 'Browsers send notifications only to pages opened over https, or on this computer as localhost. This page is on plain http, so Usual Bot alerts you only while its tab is open. The tailnet setup in the web guide gives you https.'
  }
  if (device.support === 'homeScreen') {
    return 'On iPhone and iPad, Safari sends notifications only to Usual Bot on your Home Screen. Tap Share, then Add to Home Screen, and open Usual Bot from there.'
  }
  return 'This browser can’t get notifications while Usual Bot is closed. Usual Bot alerts you while its tab is open.'
}

function Checking({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-secondary-ink">
      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
      {text}
    </p>
  )
}

/** The Mac's "Bots on this device": a switch for each Bot, and here each room too. */
function MutedSection({ gateway, device, choices }: { gateway: GatewayModel; device: PushDevice | null; choices: NotificationChoices }) {
  const [problem, setProblem] = useState<string | null>(null)
  const muted = choices.muted(gateway.id)
  const contacts: Contact[] = [...gateway.contacts].sort(rosterOrder)
  const bots = contacts.filter((contact) => contact.kind === 'agent')
  const rooms = contacts.filter((contact) => contact.kind === 'room')
  if (!bots.length && !rooms.length) return null
  const toggle = (contact: Contact, on: boolean) => {
    setProblem(null)
    const change = device ? device.setMuted(contact.id, !on) : Promise.resolve(choices.setMuted(gateway.id, contact.id, !on))
    change.catch((error: unknown) => setProblem(`Saved here, but your gateway didn’t take it yet. ${describeError(error)}`))
  }
  return (
    <SettingsSection
      title="Bots and rooms in this browser"
      footer={
        <div className="flex flex-col gap-1">
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
          <p>Turning one off here keeps it quiet in this browser only: no alerts, and its unread replies leave the count on the app’s icon.</p>
        </div>
      }
    >
      {[...bots, ...rooms].map((contact) => (
        <SettingsToggle key={contact.id} label={contact.kind === 'room' ? `${contact.name} (room)` : contact.name} checked={!muted.has(contact.id)} onChange={(on) => toggle(contact, on)} />
      ))}
    </SettingsSection>
  )
}

