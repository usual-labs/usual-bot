/**
 * Port of UsualUI/Settings/MessagingAppsSettings.swift and MessagingDialogs.swift: Settings ›
 * Gateway › Messaging apps, the apps Hermes answers on, who waits for your OK there and who's
 * allowed. Telegram connects here with Hermes's own steps; the others are set up by the main Bot in
 * its chat, and catalog apps (Hermes 1.0) install here first. Offline, it's read-only. The Gateway
 * page's row opens it in place of that page (`?page=messaging`).
 */
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { askHermes } from '@/features/askHermes/askHermes'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { Confirm } from '@/features/setup/Confirm'
import { drawsQRCodes, MessagingConnectSheet } from '@/features/setup/MessagingConnectSheet'
import { EntryButton } from '@/features/setup/ModelSettings'
import { cn } from '@/lib/utils'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { isUnencrypted } from '@/model/profile/ProfileFeatures'
import { messagingApps } from '@/model/messaging/messagingAccess'
import type { MessagingApps, PlatformCheck } from '@/model/messaging/messagingApps'
import {
  askedLine,
  canInstall,
  displayName,
  installMessage,
  type MessagingCatalogApp,
  type MessagingPlatform,
  messagingInstallRequest,
  messagingSetupRequest,
  type PairedUser,
  pairedId,
  pairingId,
  type PlatformStatus
} from '@/model/messaging/messagingPlatform'
import type { SetupPlatform } from '@/model/messaging/messagingSetup'
import { useModel } from '@/model/observable'

/** Hermes connects these here; the rest go through the main Bot. WhatsApp only once the web can show its code. */
const connectsHere: SetupPlatform[] = drawsQRCodes ? ['telegram', 'whatsapp'] : ['telegram']

function connectable(id: string): SetupPlatform | null {
  return (connectsHere as string[]).includes(id) ? (id as SetupPlatform) : null
}

function setUpWithHermes(platform: MessagingPlatform) {
  askHermes({ message: messagingSetupRequest(platform), command: 'hermes gateway setup' })
}

/** The Gateway page's row: what's connected, or how many people wait. Hidden on a Hermes without the routes. */
export function MessagingAppsEntry({ gateway, online, open }: { gateway: GatewayModel; online: boolean; open: () => void }) {
  const apps = messagingApps(gateway)
  useModel(apps)
  useEffect(() => {
    // Enough to know whether this Hermes has them, and what to say beside the name.
    if (online && apps.phase.kind !== 'ready') void apps.refresh()
    if (online && apps.pairingPhase.kind !== 'ready') void apps.refreshPairing()
  }, [apps, online])
  if (apps.phase.kind === 'unsupported') return null
  const waiting = apps.requests.length > 0
  return (
    <SettingsSection title="Messaging apps">
      <EntryButton label="Messaging apps" hint="Connect Telegram and other apps, and approve who may message your Bots" onClick={open}>
        <span className={cn('truncate', waiting ? 'text-needs-you-ink' : 'text-secondary-ink')}>{apps.summary}</span>
      </EntryButton>
    </SettingsSection>
  )
}

/** The page's sections. Reads Hermes again each time the link comes up. */
export function MessagingAppsSections({ gateway, online }: { gateway: GatewayModel; online: boolean }) {
  const apps = messagingApps(gateway)
  useModel(apps)
  const [connecting, setConnecting] = useState<SetupPlatform | null>(null)
  const [removing, setRemoving] = useState<PairedUser | null>(null)
  const [installing, setInstalling] = useState<MessagingCatalogApp | null>(null)
  useEffect(() => {
    if (!online) return
    void apps.refresh()
    void apps.refreshPairing()
  }, [apps, online])

  const phase = apps.phase
  let body: ReactNode
  if (phase.kind === 'loading') {
    body = (
      <SettingsSection title="Your apps">
        <SettingsNote role="status">
          <span className="flex items-center gap-1.5">
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            {online ? 'Loading…' : 'Shows when Hermes is back.'}
          </span>
        </SettingsNote>
      </SettingsSection>
    )
  } else if (phase.kind === 'unsupported') {
    body = (
      <SettingsSection title="Your apps">
        <SettingsNote>This Hermes can’t list its messaging apps. Update Hermes to manage them here.</SettingsNote>
      </SettingsSection>
    )
  } else if (phase.kind === 'failed') {
    body = (
      <SettingsSection title="Your apps">
        <SettingsNote tone="danger">{`Couldn’t load messaging apps: ${phase.message}`}</SettingsNote>
        <div className="px-3.5 py-2.5">
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => void apps.refresh()}>
            Try Again
          </Button>
        </div>
      </SettingsSection>
    )
  } else {
    body = (
      <>
        <RequestsSection apps={apps} online={online} />
        <YourAppsSection apps={apps} online={online} connect={setConnecting} />
        <AddSection apps={apps} online={online} connect={setConnecting} install={setInstalling} />
        <PairedSection apps={apps} online={online} remove={setRemoving} />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {(!online || apps.problem) && (
        <SettingsSection title="Status">
          {!online && <SettingsNote>You’re offline. Changes wait until Hermes is back.</SettingsNote>}
          {apps.problem && (
            <SettingsNote tone="needsYou" role="alert">
              {apps.problem}
            </SettingsNote>
          )}
        </SettingsSection>
      )}
      {body}
      {connecting && (
        <MessagingConnectSheet apps={apps} platform={connecting} online={online} isUnencrypted={isUnencrypted(gateway.summary.address)} close={() => setConnecting(null)} />
      )}
      <Confirm
        open={removing !== null}
        title={`Remove ${removing ? displayName(removing) : ''}?`}
        message={removing ? `They can’t message your Bots on ${apps.name(removing.platform)} until you approve them again.` : ''}
        action="Remove"
        destructive
        onConfirm={() => removing && void apps.revoke(removing)}
        onClose={() => setRemoving(null)}
      />
      <Confirm
        open={installing !== null}
        title={`Install ${installing?.title ?? ''}?`}
        message={installing ? installMessage(installing) : ''}
        action="Install"
        onConfirm={() => installing && void apps.install(installing)}
        onClose={() => setInstalling(null)}
      />
    </div>
  )
}

/** Someone waiting to message the Bots: Deny and Approve, as in "Waiting on you". */
function RequestsSection({ apps, online }: { apps: MessagingApps; online: boolean }) {
  if (apps.pairingPhase.kind !== 'ready' || apps.requests.length === 0) return null
  return (
    <SettingsSection title="Waiting for your OK" footer="Deny hides a request here. Hermes drops it after an hour.">
      {apps.requests.map((request) => {
        const busy = !online || apps.busy.has(pairingId(request))
        return (
          <Row key={pairingId(request)} title={displayName(request)} line={askedLine(request, apps.name(request.platform))}>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => apps.deny(request)} aria-label={`Deny ${displayName(request)}`}>
              Deny
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => void apps.approve(request)} aria-label={`Approve ${displayName(request)}`}>
              Approve
            </Button>
          </Row>
        )
      })}
    </SettingsSection>
  )
}

function YourAppsSection({ apps, online, connect }: { apps: MessagingApps; online: boolean; connect: (platform: SetupPlatform) => void }) {
  return (
    <SettingsSection title="Your apps" footer="Test asks Hermes whether people can reach your Bots there.">
      {apps.setUp.length === 0 && <SettingsNote>No messaging apps yet.</SettingsNote>}
      {apps.setUp.map((platform) => {
        const check = apps.checks.get(platform.id)
        // An app that's on with nothing saved, as Hermes 1.0 leaves one it installs from its catalog: Test would only say it isn't set up.
        const here = connectable(platform.id)
        const finish = platform.configured ? null : here ? { title: 'Connect…', perform: () => connect(here) } : { title: 'Set up with Hermes…', perform: () => setUpWithHermes(platform) }
        return (
          <Row key={platform.id} title={platform.name} line={<StatusLine status={apps.status(platform)} />} note={checkText(check)}>
            {check?.kind === 'running' ? (
              <LoaderCircle role="status" aria-label={`Testing ${platform.name}`} className="size-4 animate-spin text-secondary-ink" />
            ) : finish ? (
              <Button type="button" variant="outline" size="sm" disabled={!online} onClick={finish.perform}>
                {finish.title}
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => void apps.test(platform)} aria-label={`Test ${platform.name}`}>
                Test
              </Button>
            )}
          </Row>
        )
      })}
    </SettingsSection>
  )
}

function AddSection({
  apps,
  online,
  connect,
  install
}: {
  apps: MessagingApps
  online: boolean
  connect: (platform: SetupPlatform) => void
  install: (app: MessagingCatalogApp) => void
}) {
  const builtIn = connectsHere.flatMap((id) => apps.notSetUp.filter((platform) => platform.id === id))
  const others = apps.notSetUp.filter((platform) => connectable(platform.id) === null)
  const hasMore = others.length > 0 || apps.catalog.length > 0
  if (builtIn.length === 0 && !hasMore) return null
  return (
    <SettingsSection title="Add an app" footer={hasMore ? 'Your main Bot sets up the others in its chat.' : undefined}>
      {builtIn.map((platform) => (
        <Row key={platform.id} title={platform.name}>
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => connect(platform.id as SetupPlatform)} aria-label={`Connect ${platform.name}`}>
            Connect…
          </Button>
        </Row>
      ))}
      {hasMore && (
        <Collapsible>
          <CollapsibleTrigger className="group flex min-h-11 w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection">
            <span aria-hidden="true" className="text-secondary-ink transition-transform group-data-[state=open]:rotate-90">
              ›
            </span>
            More apps
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col divide-y divide-border border-t border-border">
            {others.map((platform) => (
              <Row key={platform.id} title={platform.name}>
                {/* Ask Hermes's sheet says what's wrong when the main Bot can't take it. */}
                <Button type="button" variant="outline" size="sm" onClick={() => setUpWithHermes(platform)} aria-label={`Set up ${platform.name} with Hermes`}>
                  Set up with Hermes…
                </Button>
              </Row>
            ))}
            {apps.catalog.map((app) => (
              <CatalogRow key={app.name} apps={apps} app={app} online={online} install={install} />
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </SettingsSection>
  )
}

/** A catalog app: Install, or the main Bot when Hermes won't install from here. */
function CatalogRow({ apps, app, online, install }: { apps: MessagingApps; app: MessagingCatalogApp; online: boolean; install: (app: MessagingCatalogApp) => void }) {
  const isInstalling = apps.installing === app.name
  return (
    <Row title={app.title} line={isInstalling ? 'Installing…' : (app.summary ?? undefined)}>
      {isInstalling ? (
        <LoaderCircle role="status" aria-label={`Installing ${app.title}`} className="size-4 animate-spin text-secondary-ink" />
      ) : canInstall(app) ? (
        <Button type="button" variant="outline" size="sm" disabled={!online || apps.installing !== null} onClick={() => install(app)} aria-label={`Install ${app.title}`}>
          Install…
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => askHermes({ message: messagingInstallRequest(app), command: `hermes plugins install ${app.name}` })}
          aria-label={`Set up ${app.title} with Hermes`}
        >
          Set up with Hermes…
        </Button>
      )}
    </Row>
  )
}

function PairedSection({ apps, online, remove }: { apps: MessagingApps; online: boolean; remove: (user: PairedUser) => void }) {
  if (apps.pairingPhase.kind !== 'ready' || apps.paired.length === 0) return null
  return (
    <SettingsSection title="Allowed people" footer="They can message your Bots on that app.">
      {apps.paired.map((user) => (
        <Row key={pairedId(user)} title={displayName(user)} line={`${apps.name(user.platform)} · ${user.userId}`}>
          <Button type="button" variant="outline" size="sm" disabled={!online || apps.busy.has(pairedId(user))} onClick={() => remove(user)} aria-label={`Remove ${displayName(user)}`}>
            Remove…
          </Button>
        </Row>
      ))}
    </SettingsSection>
  )
}

/** A name, a line under it, and its buttons; Hermes's words from a Test under all that. */
function Row({ title, line, note, children }: { title: string; line?: ReactNode; note?: string | null; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3.5 py-2.5 text-[14px]">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-ink">{title}</span>
          {line && <span className="text-[13px] leading-snug text-secondary-ink">{line}</span>}
        </div>
        {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      </div>
      {note && <p className="text-[13px] text-secondary-ink select-text">{note}</p>}
    </div>
  )
}

function StatusLine({ status }: { status: PlatformStatus }) {
  const text = status.kind === 'connected' ? 'Connected' : status.kind === 'off' ? 'Off' : status.detail
  return (
    <span className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-full',
          status.kind === 'connected' && 'bg-online',
          status.kind === 'off' && 'bg-secondary-ink',
          status.kind === 'starting' && 'bg-needs-you-ink',
          status.kind === 'failing' && 'bg-danger'
        )}
      />
      <span className="line-clamp-2">{text}</span>
    </span>
  )
}

function checkText(check: PlatformCheck | undefined): string | null {
  if (!check || check.kind === 'running') return null
  return check.text || null
}
