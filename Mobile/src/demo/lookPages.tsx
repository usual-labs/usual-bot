/** The pages further in, for `look.ts`: each alone, as a sheet. */
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { gatewayVaults } from '@/model/vault/vaults'
import { openArtifact } from '../artifacts/ArtifactScreen'
import { openNewBot } from '../bots/NewBot'
import { askHermesPage } from '../help/AskHermes'
import { bringOverPage } from '../help/BringOver'
import { reportPage } from '../help/ReportProblem'
import { openSheet, type Page } from '../kit/pages'
import { openAllowed } from '../profile/AllowedPage'
import { AppsPage } from '../profile/AppsPage'
import { ContextPage } from '../profile/ContextPage'
import { openModels } from '../profile/ModelPage'
import { PhonePage } from '../profile/PhonePage'
import { RoutinesPage } from '../profile/RoutinesPage'
import { SkillsPage } from '../profile/SkillsPage'
import { VaultPage } from '../profile/VaultPage'
import { openNewRoom } from '../rooms/NewRoom'
import { diagnosticsPage } from '../settings/DiagnosticsPage'
import { PluginsPage } from '../settings/PluginsPage'

export function lookAtPage(gateway: GatewayModel, id: string, at: string) {
  const contact = gateway.contact(id)
  const show = (title: string, render: Page['render']) => openSheet({ title, name: at, render })
  if (at === 'newbot') return openNewBot(gateway)
  if (at === 'newroom') return openNewRoom(gateway)
  if (at === 'ask') return openSheet(askHermesPage({}))
  if (at === 'bringover') return openSheet(bringOverPage())
  if (at === 'report') return openSheet(reportPage({ code: null }))
  if (at === 'diagnostics') return openSheet(diagnosticsPage)
  if (at === 'plugins') return show('Plugins', () => <PluginsPage gateway={gateway} />)
  const thread = gateway.existingThread(id)
  if (!contact) return
  const features = profileFeatures(gateway)
  // The others read their own as they open.
  if (at === 'routines') void features.routines(contact).refresh()
  if (at === 'routines') return show('Routines', () => <RoutinesPage gateway={gateway} id={id} list={features.routines(contact)} />)
  if (at === 'skills') return show('Skills', () => <SkillsPage gateway={gateway} id={id} list={features.skills(contact)} />)
  if (at === 'apps') return show('Apps', () => <AppsPage gateway={gateway} id={id} list={features.apps(contact)} connectors={features.connectors(contact)} />)
  if (at === 'phone') return show('Phone', () => <PhonePage gateway={gateway} id={id} />)
  if (at === 'vault') return show('Vault', () => <VaultPage gateway={gateway} id={id} list={gatewayVaults(gateway).vault(contact)} />)
  if (at === 'allowed') return openAllowed(gateway, id)
  if (at === 'model' && thread) return openModels(gateway, id, thread)
  if (at === 'context' && thread) return show('Context', () => <ContextPage thread={thread} />)
  // `at=artifact/signups`.
  if (at.startsWith('artifact/')) return openArtifact(gateway, contact, contact.kind === 'agent' ? profileOf(contact) : 'scribe', at.slice('artifact/'.length))
}
