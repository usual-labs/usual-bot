/**
 * The gateway's address: typed, scanned, one you signed out of or a Hermes Cloud machine. Then how to
 * sign in to it, in the same place. One added here and never signed in to isn't kept.
 */
import { useEffect, useRef, useState } from 'react'
import type { GatewaySummary } from '@shared/api'
import { firstRunLinks } from '@/features/connect/Welcome'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { useApp } from '@/model/react'
import { gatewaySetups } from '@/model/setup/gatewaySetup'
import { Button } from '../Controls'
import { RowButton } from '../kit/more'
import type { Page } from '../kit/pages'
import { Group, PageScroll, Row, TextRow } from '../kit/rows'
import { api } from '../phone/api'
import { CloudMachines } from '../settings/CloudMachines'
import { TailscaleGroup } from '../settings/PrivacyPage'
import { useAccepted } from './accepted'
import { Buttons, Fine, Heading, ProblemGroup, useWork } from './parts'
import { ScanButton, useCanScan } from './scan'
import { SignIn } from './SignIn'

/** Why it shows, which picks its line. */
export type AddressReason = 'hermes' | 'moving' | 'cloud' | 'server'

const reasons: Record<Exclude<AddressReason, 'hermes'>, { line: string; link?: { title: string; href: string } }> = {
  moving: { line: 'Connect to Hermes, then bring your bot over.' },
  cloud: { line: 'Paste your Hermes Cloud machine’s address from Nous Portal.', link: { title: 'Open Nous Portal', href: firstRunLinks.nousPortal } },
  server: { line: 'Start Hermes on your other computer, then enter its address.', link: { title: 'Open the Guide', href: firstRunLinks.hermesGuide } }
}

export const addressPage = (reason: AddressReason, onDemo: () => void): Page => ({ title: '', name: 'address', render: () => <FindHermes reason={reason} onDemo={onDemo} /> })

export function FindHermes({ reason, onDemo }: { reason: AddressReason; onDemo: () => void }) {
  const app = useApp()
  const canScan = useCanScan()
  const [address, setAddress] = useState('')
  const [gateway, setGateway] = useState<GatewaySummary | null>(null)
  const { isBusy, problem, run } = useWork()
  const isAdding = app.returnGatewayId !== null
  const signedOut = app.gateways.filter((saved) => !saved.signedIn)

  const added = useRef<string | null>(null)
  const forget = async () => {
    const id = added.current
    added.current = null
    if (id) await api.removeGateway(id)
  }
  useEffect(() => () => void forget().catch(() => undefined), [])

  const add = (request: { address: string; name?: string }) =>
    run('address', async () => {
      await forget()
      setGateway(null)
      const found = await api.addGateway(request)
      const saved = app.gateways.find((item) => item.id === found.id)
      if (saved?.signedIn) return app.switchTo(saved.id)
      if (!saved) added.current = found.id
      setGateway(found)
    })
  useAccepted((setup) => {
    gatewaySetups(app).used()
    void add({ address: setup.address, name: setup.name ?? undefined })
  })

  if (gateway) {
    return (
      <SignIn
        key={gateway.id}
        gateway={gateway}
        onSignedIn={() => (added.current = null)}
        onAnother={() => {
          setGateway(null)
          void forget().catch(() => undefined)
        }}
      />
    )
  }
  const note = reason === 'hermes' ? null : reasons[reason]
  const find = () => address.trim() !== '' && !isBusy && void add({ address })
  const remove = (saved: GatewaySummary) =>
    run('remove', async () => {
      await api.removeGateway(saved.id)
      await app.reload()
    })
  return (
    <PageScroll>
      <Heading title={isAdding ? 'Add a Gateway' : 'Find your Hermes'} line={note?.line ?? (canScan ? 'Scan its code or type its address.' : 'Type its address.')} link={note?.link} showsMark />
      {signedOut.length > 0 && (
        <Group title="Signed out on this iPhone" footer="Choose one to sign in again.">
          {signedOut.map((saved) => (
            <Row key={saved.id} label={gatewayName(saved)} disabled={isBusy} onPress={() => setGateway(saved)} hint="Signs in again" trailing={<RowButton title="Remove" label={`Remove ${gatewayName(saved)}`} tone="danger" disabled={isBusy} onPress={() => void remove(saved)} />} />
          ))}
        </Group>
      )}
      <TailscaleGroup />
      {isAdding && <CloudMachines app={app} offersSignIn={false} />}
      <ScanButton prominent />
      <Group title="Or type its address">
        <TextRow label="Gateway address" isHidden value={address} onChangeText={setAddress} placeholder="hermes.example.com" keyboardType="url" textContentType="URL" returnKeyType="go" onSubmitEditing={find} />
      </Group>
      <ProblemGroup problem={problem} />
      <Buttons>
        <Button title={isBusy ? 'Looking…' : 'Continue'} prominent disabled={isBusy || address.trim() === ''} onPress={find} />
        {isAdding ? <Button title="Cancel" disabled={isBusy} onPress={() => app.cancelAddingGateway()} /> : <Button title="Look at the Demo" disabled={isBusy} onPress={onDemo} />}
      </Buttons>
      <Fine>Your sign-in stays in this iPhone’s Keychain.</Fine>
    </PageScroll>
  )
}
