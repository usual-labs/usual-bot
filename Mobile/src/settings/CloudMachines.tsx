/** Hermes Cloud: the machines the Hermes you're connected to lists from Nous. Reading the list wakes none of them. */
import { useEffect } from 'react'
import { ActivityIndicator } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { machineState } from '@/features/settings/gateway/CloudMachinesSection'
import type { AppModel } from '@/model/AppModel'
import { type CloudMachine, cloudMachines } from '@/model/cloud/CloudMachines'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { RowButton, TryAgain } from '../kit/more'
import { Foot, Group, Note, Row } from '../kit/rows'

/** `offersSignIn`: Ask Hermes reaches the main Bot to sign in to Nous. Add Gateway isn't connected to it, so there it stays hidden. */
export function CloudMachines({ app, offersSignIn = true }: { app: AppModel; offersSignIn?: boolean }) {
  const cloud = useModel(cloudMachines(app))
  useModel(app.active)
  const home = cloud.homeId
  // Add Gateway asks the one it left.
  const isOnline = app.returnGatewayId !== null || (app.active?.linkState.isOnline ?? false)
  useEffect(() => {
    if (isOnline && home) void cloud.load()
  }, [cloud, home, isOnline])

  const { phase } = cloud
  if (phase.kind === 'hidden' || (phase.kind === 'needsSignIn' && !offersSignIn)) return null
  if (phase.kind === 'needsSignIn') {
    return (
      <Group title="Hermes Cloud">
        <Note>Sign in to Nous to see your Cloud machines.</Note>
        <Row label="Ask Hermes…" tone="accent" disabled={!isOnline} onPress={() => askHermes({ message: 'Sign in to Nous Portal so you can list my Hermes Cloud machines.' })} />
      </Group>
    )
  }
  if (phase.kind === 'failed') {
    return (
      <Group title="Hermes Cloud">
        <Note>{phase.message}</Note>
        <TryAgain run={() => cloud.refresh()} />
      </Group>
    )
  }
  if (!cloud.machines.length) return null

  const add = async (machine: CloudMachine) => {
    if (machine.state === 'asleep' && !(await confirm({ title: `Start ${machine.name}?`, message: 'It runs on your Hermes Cloud plan.', action: 'Start' }))) return
    watch('cloud.add', { asleep: machine.state === 'asleep' })
    await cloud.add(machine)
    watch('cloud.add_end', { ok: cloud.problem === null })
  }
  const isFull = !cloud.canAdd && cloud.machines.some((machine) => !cloud.savedGateway(machine))
  return (
    <Group title="Hermes Cloud" footer={cloud.problem ? <Foot tone="danger">{cloud.problem}</Foot> : isFull ? 'Usual Bot connects to two gateways at most. Sign out of one to add a machine.' : undefined}>
      {cloud.machines.map((machine) => {
        const saved = cloud.savedGateway(machine)
        const isInUse = saved?.id === app.active?.id && app.returnGatewayId === null
        return (
          <Row
            key={machine.id}
            label={machine.name}
            detail={machineState(cloud, machine)}
            value={saved && isInUse ? 'In use' : undefined}
            trailing={
              saved ? (
                !isInUse && <RowButton title="Switch" label={`Switch to ${machine.name}`} disabled={!saved.signedIn} onPress={() => app.switchTo(saved.id)} />
              ) : cloud.adding?.id === machine.id ? (
                <ActivityIndicator accessibilityLabel={machineState(cloud, machine)} />
              ) : (
                <RowButton title={machine.state === 'asleep' ? 'Add…' : 'Add'} label={`Add ${machine.name}`} disabled={cloud.adding !== null || !cloud.canAdd || !isOnline} onPress={() => void add(machine)} />
              )
            }
          />
        )
      })}
    </Group>
  )
}
