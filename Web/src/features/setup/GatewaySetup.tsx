/**
 * Port of UsualUI/Settings/GatewaySettings.swift's setup entries and AskHermesSheet.swift's
 * `AskHermesSection`: what powers Hermes, its messaging apps, Ask Hermes and Bring Over, each in a
 * section of its own on the Gateway page. Models and Messaging apps open a page in place of the
 * Gateway page, as on the Mac (its settings pane has no navigation stack). The page is the address's
 * `?page=`, replaced rather than pushed: Settings' close goes back one entry, to where it opened from.
 */
import { ChevronLeft } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { askHermes } from '@/features/askHermes/askHermes'
import { BringOverSection } from '@/features/bringOver/BringOverHost'
import { MessagingAppsEntry, MessagingAppsSections } from '@/features/setup/MessagingApps'
import { ModelSections, ModelSettingsEntry } from '@/features/setup/ModelSettings'
import { SettingsSection } from '@/features/settings/parts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { modelSetup } from '@/model/setup/modelSetup'

export type GatewaySubpage = 'models' | 'messaging'

/** The page shown in place of the Gateway page, and how to open or leave it. */
export function useGatewaySubpage(): { page: GatewaySubpage | null; open: (page: GatewaySubpage | null) => void } {
  const location = useLocation()
  const navigate = useNavigate()
  const named = new URLSearchParams(location.search).get('page')
  const page = named === 'models' || named === 'messaging' ? named : null
  const open = (next: GatewaySubpage | null) => {
    const search = new URLSearchParams(location.search)
    if (next) search.set('page', next)
    else search.delete('page')
    const query = search.toString()
    navigate({ pathname: location.pathname, search: query ? `?${query}` : '' }, { replace: true, state: location.state })
  }
  return { page, open }
}

/** The Gateway page's setup entries, below the gateways. */
export function GatewaySetupSections({ gateway, open }: { gateway: GatewayModel; open: (page: GatewaySubpage) => void }) {
  useModel(gateway)
  const online = gateway.linkState.kind === 'online'
  return (
    <>
      {/* What powers Hermes: one row, its page behind it. */}
      <ModelSettingsEntry setup={modelSetup(gateway)} online={online} open={() => open('models')} />
      {/* Telegram and the rest, and who asks to message the Bots there. */}
      <MessagingAppsEntry gateway={gateway} online={online} open={() => open('messaging')} />
      <SettingsSection title="Ask Hermes" footer="Your main Bot sets up what Usual Bot has no screen for.">
        <button
          type="button"
          onClick={() => askHermes()}
          className="flex min-h-11 w-full cursor-pointer items-center px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
        >
          Ask Hermes…
        </button>
      </SettingsSection>
      <BringOverSection />
    </>
  )
}

/** Models and keys or Messaging apps, with the way back to the Gateway page. */
export function GatewaySubpageView({ page, gateway, backLabel, close }: { page: GatewaySubpage; gateway: GatewayModel; backLabel: string; close: () => void }) {
  useModel(gateway)
  const online = gateway.linkState.kind === 'online'
  const back = useRef<HTMLButtonElement>(null)
  // A keyboard or screen reader user lands at the new page's top, not on the page's.
  useEffect(() => back.current?.focus(), [page])
  return (
    <div className="flex flex-col gap-6">
      <div>
        <button
          ref={back}
          type="button"
          onClick={close}
          className="-ml-1 flex h-9 cursor-pointer items-center gap-0.5 rounded-full pr-3 pl-1 text-[14px] text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          {backLabel}
        </button>
        <h2 className="mt-2 px-1 text-[20px] font-semibold text-ink">{page === 'models' ? 'Models and keys' : 'Messaging apps'}</h2>
      </div>
      {page === 'models' ? <ModelSections setup={modelSetup(gateway)} online={online} /> : <MessagingAppsSections gateway={gateway} online={online} />}
    </div>
  )
}
