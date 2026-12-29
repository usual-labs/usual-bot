/** Settings › Privacy & Security: the lock and the way to your tailnet. What Bots may use on this iPhone is in Connect Apps. */
import { useEffect, useState } from 'react'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { type LockState, native } from '../../modules/app-lock'
import { sayProblem } from '../kit/dialogs'
import { type Page, usePages } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Picker, Row, Toggle } from '../kit/rows'
import { tailscale } from '../phone/tailnet'

export const privacyPage: Page = { title: 'Privacy & Security', name: 'privacy', render: () => <PrivacyPage /> }

export function PrivacyPage() {
  const { push } = usePages()
  const { isOn, isAvailable } = useModel(tailscale)
  return (
    <PageScroll>
      <Lock />
      {isAvailable && (
        <Group title="Network">
          <Row label="Tailscale" symbol="network" value={isOn ? 'On' : 'Off'} opens onPress={() => push({ title: 'Tailscale', name: 'tailscale', render: () => <TailscalePage /> })} />
        </Group>
      )}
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
