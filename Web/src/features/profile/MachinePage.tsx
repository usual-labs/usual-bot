/**
 * Port of UsualUI/Profile/MachineView.swift: what the Bot runs on, a still of its computer when it
 * has one, its profile and model, and the gateway.
 */
import { useEffect } from 'react'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import type { SkillList } from '@/model/skills/SkillList'
import { ProfileForm, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { ComputerSection } from '@/features/screen/ComputerStill'
import { modelName } from '@/model/chat/modelName'
import { HermesAppButton, useHermesApp } from '@/features/settings/HermesAppButton'

/**
 * The skills the Bot can use, as the profile's Skills row counts them, once they've loaded. The
 * roster's own count is only the profile's skills folder: 0 for a Bot using 39.
 */
export function skillsOn(list: SkillList | undefined): number | null {
  return list?.phase === 'ready' ? list.skills.filter((skill) => skill.enabled).length : null
}

export function MachinePage({ gateway, contact, skills }: { gateway: GatewayModel; contact: Contact; skills?: SkillList }) {
  const details = contact.details
  const usable = skillsOn(useModel(skills))
  const online = gateway.linkState.kind === 'online'
  const hermesApp = useHermesApp()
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
      <ComputerSection gateway={gateway} contact={contact} />
      <ProfileSection title="Bot">
        <Row label="Profile" value={details?.profile} />
        <Row label="Model" value={details?.model === undefined ? undefined : modelName(details.model)} />
        <Row label="Provider" value={details?.provider} />
        <Row label="Skills" value={usable === null ? undefined : String(usable)} />
      </ProfileSection>
      <ProfileSection title="Gateway" footer={hermesApp ? undefined : 'Its model, skills and tools are set in the Hermes app.'}>
        <Row label="Address" value={gateway.summary.address} />
        <Row label="Version" value={gateway.details?.version} />
        <Row label="Status" value={status} />
        <Row label="Signed in as" value={gateway.details?.account} />
      </ProfileSection>
      {hermesApp && (
        // hermes://open/settings names no gateway or profile.
        <ProfileSection footer="Hermes may be signed in to another gateway." plain>
          <div className="px-1">
            <HermesAppButton />
          </div>
        </ProfileSection>
      )}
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
