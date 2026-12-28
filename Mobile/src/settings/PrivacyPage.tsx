/** Settings › Privacy: the lock, what each Bot may use on this iPhone, the way to your tailnet, and what you share with us. */
import { useEffect, useState } from 'react'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { type LockState, native } from '../../modules/app-lock'
import { BotAvatar } from '../kit/Avatar'
import { confirm, sayProblem } from '../kit/dialogs'
import { type Page, usePages } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Picker, Row, Toggle } from '../kit/rows'
import { phoneAccess } from '../phone/access'
import { tailscale } from '../phone/tailnet'
import { PhonePage, phoneSummary } from '../profile/PhonePage'
import { ShareUsage } from './ShareUsage'

export const privacyPage: Page = { title: 'Privacy', name: 'privacy', render: () => <PrivacyPage /> }

export function PrivacyPage() {
  const gateway = useActiveGateway()
  const { push } = usePages()
  const { isOn, isAvailable } = useModel(tailscale)
  const { choices } = useModel(phoneAccess)
  const sharing = Object.values(choices).filter((choice) => Object.values(choice).some(Boolean)).length
  return (
    <PageScroll>
      <Lock />
      {gateway && !gateway.isDemo && phoneAccess.isAvailable && (
        <Group title="This iPhone" footer="Calendar, reminders, contacts and location, for each Bot.">
          <Row label="What Bots Can Use" symbol="iphone" value={sharing === 0 ? 'Off' : `${sharing} ${sharing === 1 ? 'Bot' : 'Bots'}`} opens onPress={() => push({ title: 'What Bots Can Use', name: 'phone_access', render: () => <BotsPhone key={gateway.id} gateway={gateway} /> })} />
        </Group>
      )}
      {isAvailable && (
        <Group title="Network">
          <Row label="Tailscale" symbol="network" value={isOn ? 'On' : 'Off'} opens onPress={() => push({ title: 'Tailscale', name: 'tailscale', render: () => <TailscalePage /> })} />
        </Group>
      )}
      <ShareUsage />
    </PageScroll>
  )
}

const methods = { faceID: 'Require Face ID', touchID: 'Require Touch ID', opticID: 'Require Optic ID', passcode: 'Require Passcode' } satisfies Record<LockState['method'], string>

/** Turning it off asks first; turning it on doesn't, as the next lock asks anyway. */
function Lock() {
  const [lock, setLock] = useState<LockState | null>(null)
  const [isAsking, setAsking] = useState(false)
  useEffect(() => {
    if (!native) return
    void native.state().then(setLock)
    const listener = native.addListener('onChange', setLock)
    return () => listener.remove()
  }, [])
  if (!native || !lock) return null
  const lockModule = native
  const change = async (isOn: boolean) => {
    setAsking(true)
    try {
      if (isOn) await lockModule.turnOn()
      const isOff = isOn || (await lockModule.turnOff())
      watch('lock.switch', { on: isOn, ok: isOff })
    } catch (error) {
      sayProblem(isOn ? 'The lock didn’t turn on' : 'The lock is still on', error)
    }
    setLock(await lockModule.state())
    setAsking(false)
  }
  const setDelay = async (delay: string) => {
    await lockModule.setDelay(Number(delay))
    setLock(await lockModule.state())
  }
  return (
    <Group
      title="App Lock"
      footer={
        <>
          {!lock.canAsk && !lock.isOn && <Foot>Set a passcode in Settings › Face ID & Passcode to use the lock.</Foot>}
          <Foot>Replies and queued messages carry on. The App Switcher hides your chats.</Foot>
          <Foot>Notifications still show what Bots say. Turn off Show previews in Notifications to hide it.</Foot>
        </>
      }
    >
      <Toggle label={methods[lock.method]} isOn={lock.isOn} disabled={isAsking || (!lock.isOn && !lock.canAsk)} onChange={(isOn) => void change(isOn)} />
      {lock.isOn && (
        <Picker
          label="Lock"
          value={String(lock.delay)}
          options={[
            { value: '0', label: 'Immediately' },
            { value: '60', label: 'After 1 Minute' },
            { value: '900', label: 'After 15 Minutes' },
            { value: '3600', label: 'After 1 Hour' }
          ]}
          onChange={(delay) => void setDelay(delay)}
        />
      )}
    </Group>
  )
}

function BotsPhone({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const { push } = usePages()
  const { choices, phase, problem, saving } = useModel(phoneAccess)
  const bots = gateway.orderedContacts.filter((contact) => contact.kind === 'agent')
  const on = bots.filter((bot) => Object.values(choices[profileOf(bot)] ?? {}).some(Boolean))
  const open = (bot: Contact) => push({ title: bot.name, name: 'bot_phone', render: () => <PhonePage gateway={gateway} id={bot.id} /> })
  const stop = async () => {
    if (!(await confirm({ title: 'Turn everything off for every Bot?', message: 'They can’t use anything on this iPhone until you turn it on again.', action: 'Turn Off', destructive: true }))) return
    watch('phone.all_off', { bots: on.length })
    for (const bot of on) {
      const profile = profileOf(bot)
      for (const [key, isOn] of Object.entries(choices[profile] ?? {})) if (isOn) await phoneAccess.set(profile, key as never, false)
    }
  }
  return (
    <PageScroll>
      {(phase === 'missing' || problem) && (
        <Group>
          {phase === 'missing' && <Note tone="needsYou">Needs Hermes 0.23.6 or later, with its Hermes Mobile plugin on.</Note>}
          {problem && <Note tone="danger">{problem}</Note>}
        </Group>
      )}
      <Group footer="A Bot can use what you turn on even with the app closed, when Siri or a notification starts it. These choices are the trial’s own.">
        {bots.map((bot) => (
          <Row key={bot.id} label={bot.name} leading={<BotAvatar contact={bot} size={34} />} value={phoneSummary(choices[profileOf(bot)])} opens onPress={() => open(bot)} />
        ))}
      </Group>
      {on.length > 0 && (
        <Group>
          <Row label="Turn Off for All" tone="danger" disabled={saving.size > 0} onPress={() => void stop()} />
        </Group>
      )}
    </PageScroll>
  )
}

/** The app as a device of its own on your tailnet. */
export function TailscaleGroup() {
  const { isOn, state, problem } = useModel(tailscale)
  if (!tailscale.isAvailable) return null
  const words = state.kind === 'running' ? `Connected as ${state.name}${state.address === '' ? '' : ` (${state.address})`}.` : state.kind === 'needsLogin' ? 'Sign in to add this iPhone to your tailnet.' : state.kind === 'failed' ? 'It couldn’t start. Turn it off and on again.' : 'Starting…'
  return (
    <Group>
      <Toggle label="Built-in Tailscale" detail="Reach Hermes on your tailnet with the Tailscale app off." isOn={isOn} onChange={(on) => tailscale.setOn(on)} />
      {isOn && <Note tone={problem || state.kind === 'failed' ? 'danger' : 'secondary'}>{problem ?? words}</Note>}
      {isOn && state.kind === 'needsLogin' && <Row label="Sign In to Tailscale" tone="accent" onPress={() => tailscale.signIn()} />}
    </Group>
  )
}

function TailscalePage() {
  const gateway = useActiveGateway()
  const { isOn, state } = useModel(tailscale)
  return (
    <PageScroll>
      <TailscaleGroup />
      {gateway && !gateway.isDemo && (
        <Group footer="After changing it, connect again so the gateway is reached the new way.">
          <Row label="Connect Again" tone="accent" onPress={() => gateway.link?.reconnect()} />
        </Group>
      )}
      {isOn && state.kind === 'running' && (
        <Group footer="Takes this iPhone’s Usual Bot out of your tailnet. Your other devices stay.">
          <Row label="Sign Out of Tailscale" tone="danger" onPress={() => void tailscale.signOut()} />
        </Group>
      )}
    </PageScroll>
  )
}
