/**
 * Port of UsualUI/Settings/ModelSettingsParts.swift: the default model, with a provider and a model
 * to choose instead; the provider accounts Hermes signs in to; and the API keys it holds. Changing
 * the default asks first: it's the main Bot's model, and new Bots start with it.
 */
import { Check, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Confirm } from '@/features/setup/Confirm'
import { SettingsActions, SettingsNote, SettingsPicker, SettingsRow, SettingsSection, SettingsValue } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import type { ModelAccount, ModelChoice, ModelKey, ModelSetup, SignIn } from '@/model/setup/modelSetup'
import { cancelSignIn, finishSignIn, removeKey, saveKey, signIn, signOut } from '@/model/setup/modelSetupChanges'
import { newTab } from '@/lib/desktop'

/** Opens a provider's page in a new tab, as the Mac opens it in the browser. */
export function openPage(page: string) {
  window.open(page, '_blank', 'noopener,noreferrer')
}

export function DefaultModelSection({ setup, online }: { setup: ModelSetup; online: boolean }) {
  useModel(setup)
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [confirming, setConfirming] = useState<ModelChoice | null>(null)
  /** A pricier model, and Hermes's words about it. */
  const [pricier, setPricier] = useState<{ choice: ModelChoice; message: string } | null>(null)
  const [saving, setSaving] = useState(false)

  /** The chosen provider's models, with the one in use even when Hermes's shortlist leaves it out. */
  const modelsOf = (slug: string) => {
    const list = setup.providers.find((row) => row.slug === slug)?.models ?? []
    const current = setup.current
    return current && current.provider === slug && current.model && !list.includes(current.model) ? [current.model, ...list] : list
  }
  const models = modelsOf(provider)
  const providerKey = setup.providers.map((row) => row.slug).join('\n')
  const currentKey = setup.current ? `${setup.current.provider}\n${setup.current.model}` : ''

  // Shows what's in use, or the first provider when that isn't one Hermes can use now.
  useEffect(() => {
    const current = setup.current
    if (current && setup.providers.some((row) => row.slug === current.provider)) {
      setProvider(current.provider)
      setModel(current.model)
    } else {
      const first = setup.providers[0]?.slug ?? ''
      setProvider(first)
      setModel(modelsOf(first)[0] ?? '')
    }
    // From the current model and the providers; `modelsOf` reads the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, providerKey])

  const choice: ModelChoice | null = provider && model ? { provider, providerName: setup.name(provider), model } : null
  const changed = choice !== null && (choice.provider !== setup.current?.provider || choice.model !== setup.current?.model)

  const save = (picked: ModelChoice, confirmed: boolean) => {
    setSaving(true)
    void setup.setDefault(picked, confirmed).then((result) => {
      if (result.kind === 'needsConfirmation') setPricier({ choice: picked, message: result.message })
      else if (result.kind === 'failed') setup.setProblem(`Couldn’t change the default: ${result.message}`)
      setSaving(false)
    })
  }

  return (
    <SettingsSection title="Default" footer="Your main Bot and new Bots use it. For one chat, open its Bot’s profile.">
      <SettingsValue label="In use">{setup.summary ?? 'None'}</SettingsValue>
      {setup.providers.length === 0 ? (
        <SettingsNote>Sign in or add a key below, then choose a model here.</SettingsNote>
      ) : (
        <>
          <SettingsPicker
            label="Provider"
            value={provider}
            choices={setup.providers.map((row) => ({ value: row.slug, label: row.name }))}
            onChange={(next) => {
              setProvider(next)
              const list = modelsOf(next)
              if (!list.includes(model)) setModel(list[0] ?? '')
            }}
          />
          <SettingsPicker label="Model" value={model} choices={models.map((id) => ({ value: id, label: id }))} onChange={setModel} />
          {changed && choice && (
            <SettingsActions>
              <Button type="button" size="sm" disabled={!online || saving} onClick={() => setConfirming(choice)}>
                Make Default
              </Button>
              {saving && <LoaderCircle role="status" aria-label="Saving" className="size-4 animate-spin text-secondary-ink" />}
            </SettingsActions>
          )}
        </>
      )}
      <Confirm
        open={confirming !== null}
        title={`Use ${confirming?.model ?? ''} for your main Bot and new Bots?`}
        message="Bots with a model of their own keep it."
        action="Make Default"
        onConfirm={() => confirming && save(confirming, false)}
        onClose={() => setConfirming(null)}
      />
      <Confirm
        open={pricier !== null}
        title="Use a pricier model?"
        message={pricier?.message}
        action="Make Default"
        onConfirm={() => pricier && save(pricier.choice, true)}
        onClose={() => setPricier(null)}
      />
    </SettingsSection>
  )
}

/** Providers Hermes signs in to with an account. */
export function AccountsSection({ setup, accounts, online }: { setup: ModelSetup; accounts: ModelAccount[]; online: boolean }) {
  return (
    <SettingsSection title="Accounts" footer="You sign in in the browser. Hermes keeps the sign-in.">
      {accounts.map((account) => (
        <AccountRow key={account.id} setup={setup} account={account} online={online} />
      ))}
    </SettingsSection>
  )
}

function AccountRow({ setup, account, online }: { setup: ModelSetup; account: ModelAccount; online: boolean }) {
  useModel(setup)
  const [confirmsSignOut, setConfirmsSignOut] = useState(false)
  const state = setup.signIns.get(account.id) ?? null
  const start = () => void signIn(setup, account, openPage)
  let trailing: React.ReactNode = null
  if (state?.kind === 'starting' || state?.kind === 'code' || state?.kind === 'browser') {
    trailing = (
      <Button type="button" variant="outline" size="sm" onClick={() => void cancelSignIn(setup, account)}>
        Cancel
      </Button>
    )
  } else if (state?.kind === 'failed') {
    trailing = <SignInButton title="Try Again" account={account} online={online} onClick={start} />
  } else if (account.isSignedIn) {
    if (account.canSignOut) {
      trailing = (
        <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => setConfirmsSignOut(true)}>
          Sign Out…
        </Button>
      )
    }
  } else if (account.flow === 'elsewhere') {
    // Shown only when signed in, but say how in case Hermes changes its mind.
    if (account.command) trailing = <code className="text-[12.5px] text-secondary-ink select-text">{account.command}</code>
  } else {
    trailing = <SignInButton title="Sign In" account={account} online={online} onClick={start} />
  }
  return (
    <div className="flex flex-col gap-2 px-3.5 py-2.5 text-[14px]">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-ink">{account.name}</span>
          {account.isSignedIn ? <span className="text-[13px] text-secondary-ink">Signed in</span> : account.isFreeTrial ? <span className="text-[13px] text-secondary-ink">Free trial</span> : null}
        </div>
        {trailing}
      </div>
      {state && <SignInProgress setup={setup} account={account} state={state} />}
      <Confirm
        open={confirmsSignOut}
        title={`Sign Hermes out of ${account.name}?`}
        message="Bots that use it stop replying until you sign in again."
        action="Sign Out"
        destructive
        onConfirm={() => void signOut(setup, account)}
        onClose={() => setConfirmsSignOut(false)}
      />
    </div>
  )
}

function SignInButton({ title, account, online, onClick }: { title: string; account: ModelAccount; online: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" disabled={!online} aria-description={`Opens ${account.name} ${newTab}`} onClick={onClick}>
      {title}
    </Button>
  )
}

function SignInProgress({ setup, account, state }: { setup: ModelSetup; account: ModelAccount; state: SignIn }) {
  const [pasted, setPasted] = useState('')
  const pasteId = useId()
  const send = () => {
    if (pasted.trim() === '') return
    const code = pasted
    setPasted('')
    void finishSignIn(setup, account, code)
  }
  switch (state.kind) {
    case 'starting':
      return <Waiting text="Starting…" />
    case 'code':
      return (
        <div className="flex flex-col gap-2">
          <span className="text-ink">Enter this code on the page that opened:</span>
          <div className="flex flex-wrap items-center gap-3">
            <span aria-label={`Code ${state.code}`} className="font-mono text-[19px] font-semibold text-ink select-text">
              {state.code}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard?.writeText(state.code)}>
              Copy
            </Button>
            {!setup.isDemo && (
              <Button type="button" variant="outline" size="sm" onClick={() => openPage(state.page)}>
                Open Page
              </Button>
            )}
          </div>
          <Waiting text="Waiting for you to finish…" />
        </div>
      )
    case 'browser':
      return (
        <div className="flex flex-col gap-2">
          <label htmlFor={pasteId} className="text-ink">
            Finish on the page that opened. If it shows a code, paste it here.
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={pasteId}
              autoComplete="off"
              spellCheck={false}
              placeholder="Code or page address"
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                send()
              }}
            />
            <Button type="button" variant="outline" size="sm" disabled={pasted.trim() === ''} onClick={send}>
              Send
            </Button>
          </div>
          {!setup.isDemo && (
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => openPage(state.page)}>
                Open Page
              </Button>
            </div>
          )}
        </div>
      )
    case 'failed':
      return <span className="text-needs-you-ink">{state.message}</span>
  }
}

function Waiting({ text }: { text: string }) {
  return (
    <span role="status" className="flex items-center gap-1.5 text-[13px] text-secondary-ink">
      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
      {text}
    </span>
  )
}

/**
 * Providers that take an API key: the ones saved, with Remove, and a masked field for another. A
 * key is checked with the provider before Hermes saves it, and never shown again.
 */
export function KeysSection({ setup, keys, online }: { setup: ModelSetup; keys: ModelKey[]; online: boolean }) {
  useModel(setup)
  const [adding, setAdding] = useState('')
  const [value, setValue] = useState('')
  const [removing, setRemoving] = useState<ModelKey | null>(null)
  const unset = keys.filter((key) => !key.isSet)
  const key = unset.find((row) => row.name === adding) ?? null
  const checking = key ? setup.checking.has(key.name) : false
  const fieldId = useId()
  // The key isn't kept once you leave, or pick another provider.
  useEffect(() => setValue(''), [adding])

  const submit = () => {
    if (!key || !value.trim() || checking || !online) return
    const entered = value
    void saveKey(setup, entered, key).then((saved) => {
      if (saved) {
        setValue('')
        setAdding('')
      }
    })
  }

  return (
    <SettingsSection title="API Keys" footer="Hermes checks each key with the provider before saving it.">
      {keys
        .filter((row) => row.isSet)
        .map((row) => (
          <SettingsRow
            key={row.name}
            label={
              <span className="flex flex-col">
                <span>{row.providerName}</span>
                <span className="text-[13px] text-secondary-ink">Key saved</span>
              </span>
            }
          >
            <Button type="button" variant="outline" size="sm" className="text-danger" disabled={!online} onClick={() => setRemoving(row)}>
              Remove…
            </Button>
          </SettingsRow>
        ))}
      {setup.checksKeys && unset.length > 0 && (
        <SettingsPicker label="Add a key for" value={adding} choices={[{ value: '', label: 'Choose…' }, ...unset.map((row) => ({ value: row.name, label: row.providerName }))]} onChange={setAdding} />
      )}
      {key && (
        // Not a form: the page may sit in a sheet's form already. Return checks the key.
        <div className="flex flex-col gap-2 px-3.5 py-2.5">
          <label htmlFor={fieldId} className="text-[13px] text-secondary-ink">
            {key.providerName} API key
          </label>
          <Input
            id={fieldId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the key"
            value={value}
            disabled={checking}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              submit()
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" disabled={!value.trim() || checking || !online} onClick={submit}>
              {checking ? 'Checking…' : 'Check and Save'}
            </Button>
            {checking && <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-secondary-ink" />}
            <span className="flex-1" />
            {key.page && !setup.isDemo && (
              <a className="text-[13px] text-ink underline" href={key.page} target="_blank" rel="noreferrer">
                Get a Key
              </a>
            )}
          </div>
        </div>
      )}
      <Confirm
        open={removing !== null}
        title={`Remove the ${removing?.providerName ?? ''} key from Hermes?`}
        message="Bots that use it stop replying."
        action="Remove"
        destructive
        onConfirm={() => removing && void removeKey(setup, removing)}
        onClose={() => setRemoving(null)}
      />
    </SettingsSection>
  )
}

/** A line saying the last change went through. */
export function Notice({ text }: { text: string }) {
  return (
    <SettingsNote tone="ink" role="status">
      <span className="flex items-center gap-1.5">
        <Check aria-hidden="true" className="size-4" />
        {text}
      </span>
    </SettingsNote>
  )
}
