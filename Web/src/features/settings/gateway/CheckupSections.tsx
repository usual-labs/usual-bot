/**
 * Port of UsualUI/Settings/GatewaySettings.swift's checkup: the gateway's name and one line about
 * it, what works, and what's worth doing, each with one button. While offline it says it checks
 * again; the first read shows "Checking Hermes…".
 *
 * The Mac's "iPhone can connect" row isn't here: our server dials the gateway, so the page can't
 * see which devices reach it.
 */
import { useEffect } from 'react'
import { isTailnet } from '@/gateway/errors'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { PlainSection } from '@/features/settings/gateway/PlainSection'
import { Spinner, WorthDoingRow } from '@/features/settings/gateway/WorthDoingRow'
import { SettingsNote, SettingsSection, SettingsValue } from '@/features/settings/parts'
import type { GatewaySummary } from '@shared/api'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { mainModelLabel } from '@/model/checkup/hermesUpdate'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { modelSetup } from '@/model/setup/modelSetup'
import { useModel } from '@/model/observable'
import { isDesktop } from '@/lib/desktop'

/** How our server reaches it, in a word: Tailscale, this server, your network or the internet. */
export function routeName(address: string): string | null {
  let host: string
  try {
    host = new URL(address).hostname.replace(/^\[|\]$/g, '').toLowerCase()
  } catch {
    return null
  }
  if (isTailnet(address)) return 'Tailscale'
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host.startsWith('127.')) return isDesktop ? 'This Mac' : 'This server'
  if (/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host) || /\.(local|lan|home\.arpa)$/.test(host) || !host.includes('.')) return 'Your network'
  return 'Internet'
}

/** "Hermes 0.23.6 · 5 Bots · Tailscale": what's known of it. */
export function summaryLine(gateway: GatewayModel, summary: GatewaySummary): string | null {
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').length
  const parts = [
    gateway.details?.version ? `Hermes ${gateway.details.version}` : null,
    gateway.contacts.length ? `${bots} ${bots === 1 ? 'Bot' : 'Bots'}` : null,
    routeName(summary.address)
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

export function CheckupSections({ gateway, summary }: { gateway: GatewayModel; summary: GatewaySummary }) {
  const checkup = useModel(gatewayCheckup(gateway))
  useModel(gateway)
  const online = checkup.isOnline
  useEffect(() => {
    if (online && !checkup.hasChecked) void checkup.refresh()
  }, [checkup, online])
  const line = summaryLine(gateway, summary)
  const setup = useModel(modelSetup(gateway))
  // The Model row (Models and keys) stands for it where Hermes has that page's routes.
  const model = setup.phase.kind === 'unsupported' ? mainModelLabel(checkup.mainModel) : null
  const rows = checkup.worthDoing
  const name = gatewayName(summary)

  return (
    <>
      <PlainSection label={name}>
        <div className="flex flex-col gap-1 px-3.5 py-3">
          <h3 className="line-clamp-2 text-[20px] font-semibold text-ink">{name}</h3>
          {line && <p className="text-[14px] text-secondary-ink">{line}</p>}
        </div>
      </PlainSection>
      {!online ? (
        <SettingsSection title="Worth doing">
          <SettingsNote>Checks again when you’re back online.</SettingsNote>
        </SettingsSection>
      ) : !checkup.hasChecked ? (
        <PlainSection label="Checkup">
          <p role="status" className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-secondary-ink">
            <Spinner />
            Checking Hermes…
          </p>
        </PlainSection>
      ) : (
        <>
          {model && (
            <SettingsSection title="Working">
              <SettingsValue label="Model">{model}</SettingsValue>
            </SettingsSection>
          )}
          {rows.length > 0 && (
            <SettingsSection title="Worth doing">
              {rows.map((row) => (
                <WorthDoingRow key={row.kind} gateway={gateway} row={row} name={name} />
              ))}
            </SettingsSection>
          )}
        </>
      )}
    </>
  )
}
