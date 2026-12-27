/**
 * Port of UsualUI/Settings/CloudMachinesSection.swift: Hermes Cloud, the machines the Hermes you're
 * connected to lists from Nous, each with its state and Add. Settings › Gateway shows it for the
 * gateway in use, Add Gateway for the one it left. Hidden on a Hermes without the Cloud routes.
 * Reading the list never wakes a machine; Add on one that's asleep asks first, because starting it
 * runs on the Hermes Cloud plan.
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { askHermes } from '@/features/askHermes/askHermes'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { Spinner } from '@/features/settings/gateway/WorthDoingRow'
import { SettingsRow, SettingsSection } from '@/features/settings/parts'
import type { AppModel } from '@/model/AppModel'
import { type CloudMachine, cloudMachines } from '@/model/cloud/CloudMachines'
import { useModel } from '@/model/observable'

export function machineState(cloud: ReturnType<typeof cloudMachines>, machine: CloudMachine): string {
  if (cloud.adding?.id === machine.id) return cloud.adding.step === 'starting' ? 'Starting…' : 'Connecting…'
  if (machine.state === 'running') return machine.address ? 'Running' : 'Setting up'
  return machine.state === 'asleep' ? 'Asleep' : 'Starting…'
}

/** `offersSignIn`: Settings, where Ask Hermes reaches the main Bot to sign in to Nous. Add Gateway isn't connected to it, so there the section stays hidden. */
export function CloudMachinesSection({ app, offersSignIn = true }: { app: AppModel; offersSignIn?: boolean }) {
  const cloud = useModel(cloudMachines(app))
  useModel(app.active)
  const [confirming, setConfirming] = useState<CloudMachine | null>(null)
  const home = cloud.homeId
  // Settings needs the gateway in use online; Add Gateway asks the one it left, through our server.
  const isOnline = app.returnGatewayId !== null || (app.active?.linkState.isOnline ?? false)

  useEffect(() => {
    if (isOnline && home) void cloud.load()
  }, [cloud, home, isOnline])

  const add = (machine: CloudMachine) => {
    setConfirming(null)
    void cloud.add(machine)
  }

  if (cloud.phase.kind === 'hidden') return null
  if (cloud.phase.kind === 'needsSignIn') {
    if (!offersSignIn) return null
    return (
      <SettingsSection title="Hermes Cloud">
        <SettingsRow label="Sign in to Nous to see your Cloud machines.">
          <Button type="button" variant="outline" size="sm" disabled={!isOnline} onClick={() => askHermes({ message: 'Sign in to Nous Portal so you can list my Hermes Cloud machines.' })}>
            Ask Hermes…
          </Button>
        </SettingsRow>
      </SettingsSection>
    )
  }
  if (cloud.phase.kind === 'failed') {
    return (
      <SettingsSection title="Hermes Cloud">
        <SettingsRow label={<span className="text-secondary-ink">{cloud.phase.message}</span>}>
          <Button type="button" variant="outline" size="sm" disabled={cloud.isLoading || !isOnline} onClick={() => void cloud.refresh()}>
            Try Again
          </Button>
        </SettingsRow>
      </SettingsSection>
    )
  }
  if (!cloud.machines.length) return null

  // At the limit, with a machine left that isn't one of this server's gateways.
  const atLimit = !cloud.canAdd && cloud.machines.some((machine) => !cloud.savedGateway(machine))
  const footer = cloud.problem ? (
    <span role="alert" className="text-danger">
      {cloud.problem}
    </span>
  ) : atLimit ? (
    'Usual Bot connects to two gateways at most. Sign out of one to add a machine.'
  ) : undefined

  return (
    <SettingsSection title="Hermes Cloud" footer={footer}>
      {cloud.machines.map((machine) => {
        const saved = cloud.savedGateway(machine)
        let action
        if (saved) {
          action =
            saved.id === app.active?.id && app.returnGatewayId === null ? (
              <span className="text-secondary-ink">In use</span>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={!saved.signedIn} onClick={() => app.switchTo(saved.id)}>
                Switch
              </Button>
            )
        } else if (cloud.adding?.id === machine.id) {
          action = <Spinner label={machineState(cloud, machine)} />
        } else {
          action = (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cloud.adding !== null || !cloud.canAdd || !isOnline}
              onClick={() => (machine.state === 'asleep' ? setConfirming(machine) : add(machine))}
            >
              {machine.state === 'asleep' ? 'Add…' : 'Add'}
            </Button>
          )
        }
        return (
          <SettingsRow
            key={machine.id}
            label={
              <span className="flex flex-col gap-0.5">
                <span className="truncate">{machine.name}</span>
                <span className="text-[13px] text-secondary-ink">{machineState(cloud, machine)}</span>
              </span>
            }
          >
            {action}
          </SettingsRow>
        )
      })}
      <Confirm
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={`Start ${confirming?.name ?? ''}?`}
        message="It runs on your Hermes Cloud plan."
        verb="Start"
        onConfirm={() => confirming && add(confirming)}
      />
    </SettingsSection>
  )
}
