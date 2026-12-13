/**
 * Port of UsualUI/Settings/ModelSettings.swift: Settings › Gateway's Models and keys row and page,
 * what powers Hermes: whether it works, the free model, the default model, accounts, keys and your
 * own servers. Hidden on a Hermes without the model routes. The row opens the page in place of the
 * Gateway page, as the Mac's settings pane does (`?page=models`, `GatewaySubpage`).
 *
 * `ModelSetupSheet` is the same page in a dialog, for "I'm new" and a failed reply's card.
 */
import { AlertTriangle, ChevronRight, LoaderCircle } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { SheetForm } from '@/features/profile/SheetForm'
import { FreeModelSection } from '@/features/setup/FreeModel'
import { AccountsSection, DefaultModelSection, KeysSection, Notice } from '@/features/setup/ModelSettingsParts'
import { SettingsNote, SettingsSection, SettingsValue } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import { isShownAccount, type ModelSetup } from '@/model/setup/modelSetup'

/** The Gateway page's row: the default provider and model, or Not working. */
export function ModelSettingsEntry({ setup, online, open }: { setup: ModelSetup; online: boolean; open: () => void }) {
  useModel(setup)
  useEffect(() => {
    if (online) void setup.refresh()
  }, [setup, online])
  if (setup.phase.kind === 'unsupported') return null
  return (
    <SettingsSection title="Models and keys">
      <EntryButton label="Model" hint="Choose what powers Hermes, sign in and add keys" onClick={open}>
        {setup.notWorking !== null ? <span className="text-needs-you-ink">Not working</span> : setup.summary ? <span className="truncate text-secondary-ink">{setup.summary}</span> : null}
      </EntryButton>
    </SettingsSection>
  )
}

/** A row that opens a page in place of this one: its label, what's there, and a chevron. */
export function EntryButton({ label, hint, onClick, children }: { label: string; hint: string; onClick: () => void; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-description={hint}
      className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
    >
      <span className="shrink-0">{label}</span>
      <span className="flex min-w-0 flex-1 justify-end">{children}</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
    </button>
  )
}

/** What powers Hermes, as sections of a settings page. Reads Hermes again each time the link comes up. */
export function ModelSections({ setup, online }: { setup: ModelSetup; online: boolean }) {
  useModel(setup)
  useEffect(() => {
    if (online) void setup.refresh()
  }, [setup, online])
  const phase = setup.phase
  if (phase.kind === 'loading') {
    return (
      <SettingsSection title="Model">
        <SettingsNote role="status">
          <span className="flex items-center gap-1.5">
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            {online ? 'Loading…' : 'Shows when Hermes is back.'}
          </span>
        </SettingsNote>
      </SettingsSection>
    )
  }
  if (phase.kind === 'unsupported') {
    return (
      <SettingsSection title="Model">
        <SettingsNote>This Hermes can’t change its model from here. Update Hermes to add it.</SettingsNote>
      </SettingsSection>
    )
  }
  if (phase.kind === 'failed') {
    return (
      <SettingsSection title="Model">
        <SettingsNote tone="danger">{phase.message}</SettingsNote>
        <div className="px-3.5 py-2.5">
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => void setup.refresh()}>
            Try Again
          </Button>
        </div>
      </SettingsSection>
    )
  }
  const accounts = setup.accounts?.filter(isShownAccount) ?? []
  return (
    <div className="flex flex-col gap-6">
      <Status setup={setup} online={online} />
      <FreeModelSection setup={setup} online={online} />
      <DefaultModelSection setup={setup} online={online} />
      {accounts.length > 0 && <AccountsSection setup={setup} accounts={accounts} online={online} />}
      {setup.keys && setup.keys.length > 0 && <KeysSection setup={setup} keys={setup.keys} online={online} />}
      {setup.endpoints && setup.endpoints.length > 0 && (
        // Your own OpenAI-compatible servers, as Hermes lists them. Adding one stays in Hermes for now.
        <SettingsSection title="Your Servers" footer="Their models are in the list above. Add a server in Hermes.">
          {setup.endpoints.map((endpoint) => (
            <SettingsValue key={endpoint.id} label={endpoint.name}>
              <span className="flex flex-col items-end">
                <span>{endpoint.model ? `${endpoint.model} · ${endpoint.address}` : endpoint.address}</span>
                {endpoint.isInUse && <span className="text-ink">In use</span>}
              </span>
            </SettingsValue>
          ))}
        </SettingsSection>
      )}
    </div>
  )
}

/** Whether Hermes can reply, the last change, and being offline. */
function Status({ setup, online }: { setup: ModelSetup; online: boolean }) {
  if (setup.notWorking === null && setup.problem === null && setup.notice === null && online) return null
  const nextStep = setup.freeModel && !setup.usesFreeModel ? 'Use the free model, sign in or add a key below.' : 'Sign in, add a key or choose another model below.'
  return (
    <SettingsSection title="Status">
      {setup.notWorking !== null && (
        <div className="flex flex-col gap-1 px-3.5 py-2.5 text-[14px]" role="status">
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            <AlertTriangle aria-hidden="true" className="size-4 text-needs-you-ink" />
            Hermes can’t reply
          </span>
          <span className="text-secondary-ink">{setup.notWorking}</span>
          <span className="text-ink">{nextStep}</span>
        </div>
      )}
      {setup.problem !== null ? (
        <SettingsNote tone="needsYou" role="alert">
          {setup.problem}
        </SettingsNote>
      ) : setup.notice !== null ? (
        <Notice text={setup.notice} />
      ) : null}
      {!online && <SettingsNote>You’re offline. You can change this when Hermes is back.</SettingsNote>}
    </SettingsSection>
  )
}

/** The Model page over the app, from "I'm new" or a reply that failed for want of a working provider. */
export function ModelSetupSheet({ setup, online, close }: { setup: ModelSetup; online: boolean; close: () => void }) {
  return (
    <SheetForm title="Model" action={{ title: 'Done', perform: close }} wide>
      <ModelSections setup={setup} online={online} />
    </SheetForm>
  )
}
