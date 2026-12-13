/** Port of UsualUI/Profile/MachineView.swift: what the Bot runs on, its profile and model, and the gateway. */
import { useEffect } from 'react'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { ProfileForm, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { modelName } from '@/model/chat/modelName'

export function MachinePage({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const details = contact.details
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void gateway.loadDetails()
  }, [gateway, online])
  const status =
    gateway.linkState.kind === 'connecting'
      ? 'Connecting…'
      : gateway.linkState.kind === 'offline'
        ? 'Offline'
        : gateway.details?.isHealthy === false
          ? 'Connected, some parts need attention'
          : 'Connected'
  return (
    <ProfileForm>
      <ProfileSection title="Bot">
        <Row label="Profile" value={details?.profile} />
        <Row label="Model" value={details?.model === undefined ? undefined : modelName(details.model)} />
        <Row label="Provider" value={details?.provider} />
        <Row label="Skills" value={details?.skillCount === undefined ? undefined : String(details.skillCount)} />
      </ProfileSection>
      <ProfileSection title="Gateway" footer="Its model, skills and tools are set in the Hermes app.">
        <Row label="Address" value={gateway.summary.address} />
        <Row label="Version" value={gateway.details?.version} />
        <Row label="Status" value={status} />
        <Row label="Signed in as" value={gateway.details?.account} />
      </ProfileSection>
    </ProfileForm>
  )
}

function Row({ label, value }: { label: string; value: string | undefined }) {
  if (!value) return null
  return (
    <ProfileRow className="justify-between">
      <span>{label}</span>
      <span className="min-w-0 truncate text-right text-secondary-ink select-text" title={value}>
        {value}
      </span>
    </ProfileRow>
  )
}
