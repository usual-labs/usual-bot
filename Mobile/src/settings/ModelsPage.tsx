/** What powers Hermes: whether it works, the free model, the default model, accounts, keys and your own servers. */
import { useEffect, useState } from 'react'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { isShownAccount, type ModelChoice, type ModelSetup, modelSetup } from '@/model/setup/modelSetup'
import { stopwatch, watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { TryAgain } from '../kit/more'
import type { Page } from '../kit/pages'
import { Busy, Group, Note, PageScroll, Picker, Row } from '../kit/rows'
import { FreeModelGroup } from './FreeModel'
import { Accounts } from './ModelAccounts'
import { Keys } from './ModelKeys'

/** Pushed from Settings, or a sheet of its own from "I'm new" and a failed reply. */
export const modelsPage = (gateway: GatewayModel): Page => ({ title: 'Models and Keys', name: 'models', render: () => <ModelsPage gateway={gateway} /> })

function ModelsPage({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const setup = useModel(modelSetup(gateway))
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void setup.refresh()
  }, [setup, online])
  const { phase } = setup
  if (phase.kind !== 'ready') {
    return (
      <PageScroll>
        <Group>
          {phase.kind === 'loading' ? online ? <Busy label="Loading…" /> : <Note>Shows when Hermes is back.</Note> : null}
          {phase.kind === 'unsupported' && <Note>This Hermes can’t change its model from here. Update Hermes to add it.</Note>}
          {phase.kind === 'failed' && <Note tone="danger">{phase.message}</Note>}
          {phase.kind === 'failed' && online && <TryAgain run={() => setup.refresh()} />}
        </Group>
      </PageScroll>
    )
  }
  const accounts = setup.accounts?.filter(isShownAccount) ?? []
  return (
    <PageScroll>
      <Status setup={setup} online={online} />
      <FreeModelGroup setup={setup} online={online} />
      <DefaultModel setup={setup} online={online} />
      {accounts.length > 0 && <Accounts setup={setup} accounts={accounts} online={online} />}
      {setup.keys && setup.keys.length > 0 && <Keys setup={setup} keys={setup.keys} online={online} />}
      {setup.endpoints && setup.endpoints.length > 0 && (
        // Your own OpenAI-compatible servers, as Hermes lists them. Adding one stays in Hermes.
        <Group title="Your Servers" footer="Their models are in the list above. Add a server in Hermes.">
          {setup.endpoints.map((endpoint) => (
            <Row key={endpoint.id} label={endpoint.name} detail={endpoint.model ? `${endpoint.model} · ${endpoint.address}` : endpoint.address} value={endpoint.isInUse ? 'In use' : undefined} />
          ))}
        </Group>
      )}
    </PageScroll>
  )
}

/** Whether Hermes can reply, the last change, and being offline. */
function Status({ setup, online }: { setup: ModelSetup; online: boolean }) {
  if (setup.notWorking === null && setup.problem === null && setup.notice === null && online) return null
  return (
    <Group title="Status">
      {setup.notWorking !== null && <Row label="Hermes can’t reply" detail={setup.notWorking} symbol="exclamationmark.triangle" tone="needsYou" />}
      {setup.notWorking !== null && <Note tone="ink">{setup.freeModel && !setup.usesFreeModel ? 'Use the free model, sign in or add a key below.' : 'Sign in, add a key or choose another model below.'}</Note>}
      {setup.problem !== null ? <Note tone="danger">{setup.problem}</Note> : setup.notice !== null ? <Row label={setup.notice} symbol="checkmark" /> : null}
      {!online && <Note>You’re offline. You can change this when Hermes is back.</Note>}
    </Group>
  )
}

/** The default model, with a provider and a model to choose instead. It's the main Bot's, and new Bots start with it, so changing it asks. */
function DefaultModel({ setup, online }: { setup: ModelSetup; online: boolean }) {
  const { current, providers } = setup
  const [picked, setPicked] = useState<{ provider: string; model: string } | null>(null)
  const [isSaving, setSaving] = useState(false)
  /** A provider's models, with the one in use even when Hermes's shortlist leaves it out. */
  const modelsOf = (slug: string) => {
    const list = providers.find((row) => row.slug === slug)?.models ?? []
    return current && current.provider === slug && current.model && !list.includes(current.model) ? [current.model, ...list] : list
  }
  // What's in use, or the first provider when that isn't one Hermes can use now.
  const isUsable = current !== null && providers.some((row) => row.slug === current.provider)
  const first = providers[0]?.slug ?? ''
  const shown = picked && providers.some((row) => row.slug === picked.provider) ? picked : isUsable ? { provider: current.provider, model: current.model } : { provider: first, model: modelsOf(first)[0] ?? '' }
  const choice: ModelChoice | null = shown.provider && shown.model ? { ...shown, providerName: setup.name(shown.provider) } : null
  const isChanged = choice !== null && (choice.provider !== current?.provider || choice.model !== current?.model)

  const save = async (choice: ModelChoice) => {
    if (!(await confirm({ title: `Use ${choice.model} for your main Bot and new Bots?`, message: 'Bots with a model of their own keep it.', action: 'Make Default' }))) return
    const ms = stopwatch()
    setSaving(true)
    try {
      let result = await setup.setDefault(choice, false)
      if (result.kind === 'needsConfirmation') {
        if (!(await confirm({ title: 'Use a pricier model?', message: result.message, action: 'Make Default' }))) return
        result = await setup.setDefault(choice, true)
      }
      watch('model.default', { how: result.kind, ms: ms() })
      if (result.kind === 'failed') setup.setProblem(`Couldn’t change the default: ${result.message}`)
      else setPicked(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Group title="Default" footer="Your main Bot and new Bots use it. For one chat, open its Bot’s profile.">
      <Row label="In use" value={setup.summary ?? 'None'} />
      {providers.length === 0 && <Note>Sign in or add a key below, then choose a model here.</Note>}
      {providers.length > 0 && (
        <Picker
          label="Provider"
          value={shown.provider}
          options={providers.map((row) => ({ value: row.slug, label: row.name }))}
          onChange={(provider) => {
            const list = modelsOf(provider)
            setPicked({ provider, model: list.includes(shown.model) ? shown.model : (list[0] ?? '') })
          }}
        />
      )}
      {providers.length > 0 && <Picker label="Model" value={shown.model} options={modelsOf(shown.provider).map((id) => ({ value: id, label: id }))} onChange={(model) => setPicked({ provider: shown.provider, model })} />}
      {choice && isChanged && <Row label="Make Default…" tone="accent" isBusy={isSaving} disabled={!online || isSaving} onPress={() => void save(choice)} />}
    </Group>
  )
}
