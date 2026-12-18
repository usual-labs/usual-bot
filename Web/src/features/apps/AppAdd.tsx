/**
 * Port of UsualUI/Profile/AppAddSheet.swift: adds an app, one from Hermes's catalog with the keys
 * it asks for, or one you describe. Hermes 1.0 has no catalog, so there it's Custom alone. Keys and
 * tokens live only in this sheet and go to the gateway when you add; closing clears them.
 */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useModel } from '@/model/observable'
import {
  catalogTitle,
  draftHasSecret,
  draftIsComplete,
  emptyServerDraft,
  entryUsesSignIn,
  type MCPCatalogEntry,
  type MCPServerDraft
} from '@/model/apps/mcpServer'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { UnencryptedConsent } from '@/features/profile/ProfileParts'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'

type Source = 'catalog' | 'custom'

/**
 * `close` gets a new app's name when it wants signing in next. `connectorNames` are connected
 * accounts' names by slug, which name catalog entries better than their IDs.
 */
export function AppAdd({
  list: shared,
  connectorNames,
  close
}: {
  list: MCPServerList
  connectorNames: ReadonlyMap<string, string>
  close: (signInNext?: string) => void
}) {
  const list = useModel(shared)
  const [picked, setSource] = useState<Source>('catalog')
  // Custom once Hermes says it has no catalog.
  const source: Source = list.catalogRemoved ? 'custom' : picked
  const [search, setSearch] = useState('')
  const [entry, setEntry] = useState<MCPCatalogEntry | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [draft, setDraft] = useState<MCPServerDraft>(emptyServerDraft)
  const [adding, setAdding] = useState(false)
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  useEffect(() => {
    shared.clearMessages()
    void shared.loadCatalog()
  }, [shared])
  /** A token or key would go out with this add. */
  const sendsSecret = source === 'custom' ? draftHasSecret(draft) : entry !== null && Object.values(values).some((value) => value !== '')
  const canAdd =
    !adding &&
    (!list.isUnencrypted || !sendsSecret || allowsUnencrypted) &&
    (source === 'custom' ? draftIsComplete(draft) : entry !== null && entry.requiredEnv.every((key) => !key.required || (values[key.name] ?? '') !== ''))
  const pick = (picked: MCPCatalogEntry | null) => {
    setEntry(picked)
    setValues({})
    setAllowsUnencrypted(false)
  }
  const add = async () => {
    if (!canAdd) return
    setAdding(true)
    let added: boolean
    let signInNext: string | undefined
    if (source === 'custom') {
      added = await list.add(draft, allowsUnencrypted)
      if (draft.kind === 'web' && draft.auth === 'signIn') signInNext = draft.name.trim()
    } else {
      if (!entry) return setAdding(false)
      added = await list.install(entry, values, allowsUnencrypted)
      if (entryUsesSignIn(entry)) signInNext = entry.name
    }
    setAdding(false)
    // A failure keeps the form to fix and try again, unless you cancel.
    if (added) close(signInNext)
  }
  const ids = { search: useId(), name: useId(), url: useId(), command: useId(), args: useId(), token: useId() }
  const query = search.trim().toLowerCase()
  const title = (item: MCPCatalogEntry) => catalogTitle(item, connectorNames)
  const shown = list.catalog.filter((item) => !query || [item.name, title(item), item.description].some((text) => text.toLowerCase().includes(query)))
  return (
    <SheetForm
      title="New App"
      back={source === 'catalog' && entry ? { label: 'Back to the catalog', perform: () => pick(null) } : null}
      cancel={() => close()}
      action={source === 'custom' || entry ? { title: 'Add', enabled: canAdd, perform: () => void add() } : null}
      busy={adding ? 'Adding…' : null}
    >
      {/* Shown once Hermes says it has a catalog, so 1.0 never flashes a tab it lacks. */}
      {list.catalogPhase !== 'loading' && !list.catalogRemoved && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={source}
          onValueChange={(value) => value && setSource(value as Source)}
          aria-label="Add from"
          className="w-full"
        >
          <ToggleGroupItem value="catalog" className="flex-1">
            Catalog
          </ToggleGroupItem>
          <ToggleGroupItem value="custom" className="flex-1">
            Custom
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      {source === 'catalog' && !entry && (
        <>
          <label htmlFor={ids.search} className="sr-only">
            Search the catalog
          </label>
          <Input id={ids.search} type="search" value={search} placeholder="Search the catalog" onChange={(event) => setSearch(event.target.value)} />
          <div className="flex flex-col gap-1">
            {list.catalogPhase === 'loading' && (
              <div className="flex justify-center py-3" role="status" aria-label="Loading the catalog">
                <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
              </div>
            )}
            {list.catalogPhase === 'failed' && <p className="text-[13px] text-danger">Couldn’t load the catalog: {list.catalogFailure}</p>}
            {list.catalogPhase === 'ready' && shown.length === 0 && (
              <p className="text-[13px] text-secondary-ink">Nothing matches. Try Custom.</p>
            )}
            {list.catalogPhase === 'ready' && shown.map((item) => <CatalogRow key={item.name} entry={item} title={title(item)} pick={() => pick(item)} />)}
          </div>
        </>
      )}
      {source === 'catalog' && entry && (
        <>
          <SheetSection
            footer={
              <div className="flex flex-col gap-1">
                {entryUsesSignIn(entry) && <p>After adding it, sign in with its provider in your browser.</p>}
                {entry.needsInstall && <p>The gateway fetches and builds it first, which can take a few minutes.</p>}
                {entry.installed && <p>It’s already added. Adding it again replaces its settings.</p>}
              </div>
            }
          >
            <p className="text-[15px] font-semibold text-ink">{title(entry)}</p>
            <p className="text-[13px] text-secondary-ink">{entry.description}</p>
            {(entry.url ?? entry.command) && (
              <p className="text-[12.5px] break-all text-secondary-ink select-text">
                {entry.url ? `Connects to ${entry.url}` : `Runs ${entry.command} on the gateway’s machine`}
              </p>
            )}
          </SheetSection>
          {entry.requiredEnv.length > 0 && (
            <SheetSection title="Keys" footer="Keys go to the gateway and are saved there. This device doesn’t keep them.">
              {entry.requiredEnv.map((key) => (
                <KeyField key={key.name} label={key.required ? (key.prompt ?? key.name) : `${key.prompt ?? key.name} (optional)`} name={key.name} value={values[key.name] ?? ''} set={(value) => setValues({ ...values, [key.name]: value })} />
              ))}
            </SheetSection>
          )}
        </>
      )}
      {source === 'custom' && (
        <>
          <SheetSection footer={draft.kind === 'program' && 'The gateway runs this program on its machine, with Hermes’s permissions. Add only one you trust.'}>
            <Field id={ids.name} label="Name, like docs" value={draft.name} set={(name) => setDraft({ ...draft, name })} />
            <ToggleGroup type="single" variant="outline" size="sm" value={draft.kind} onValueChange={(kind) => kind && setDraft({ ...draft, kind: kind as MCPServerDraft['kind'] })} aria-label="Kind" className="w-full">
              <ToggleGroupItem value="web" className="flex-1">
                Web address
              </ToggleGroupItem>
              <ToggleGroupItem value="program" className="flex-1">
                Program
              </ToggleGroupItem>
            </ToggleGroup>
            {draft.kind === 'web' ? (
              <Field id={ids.url} label="Address, like https://example.com/mcp" value={draft.url} set={(url) => setDraft({ ...draft, url })} />
            ) : (
              <>
                <Field id={ids.command} label="Command, like npx" value={draft.command} set={(command) => setDraft({ ...draft, command })} />
                <Field id={ids.args} label="Arguments, separated by spaces" value={draft.arguments} set={(text) => setDraft({ ...draft, arguments: text })} />
              </>
            )}
          </SheetSection>
          {draft.kind === 'web' && (
            <SheetSection
              title="Sign-in"
              footer={
                draft.auth === 'token'
                  ? 'The token goes to the gateway and is saved there. This device doesn’t keep it.'
                  : draft.auth === 'signIn' && 'After adding it, sign in with its provider in your browser.'
              }
            >
              <ToggleGroup type="single" variant="outline" size="sm" value={draft.auth} onValueChange={(auth) => auth && setDraft({ ...draft, auth: auth as MCPServerDraft['auth'] })} aria-label="Sign-in" className="w-full">
                <ToggleGroupItem value="none" className="flex-1">
                  None
                </ToggleGroupItem>
                <ToggleGroupItem value="token" className="flex-1">
                  Token
                </ToggleGroupItem>
                <ToggleGroupItem value="signIn" className="flex-1">
                  Provider page
                </ToggleGroupItem>
              </ToggleGroup>
              {draft.auth === 'token' && (
                <>
                  <label htmlFor={ids.token} className="sr-only">
                    Token
                  </label>
                  <Input id={ids.token} type="password" autoComplete="off" placeholder="Token" value={draft.token} onChange={(event) => setDraft({ ...draft, token: event.target.value })} />
                </>
              )}
            </SheetSection>
          )}
        </>
      )}
      {list.isUnencrypted && sendsSecret && <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />}
      {list.problem && (
        <p className="text-[13px] text-danger" role="alert">
          {list.problem}
        </p>
      )}
    </SheetForm>
  )
}

function Field({ id, label, value, set }: { id: string; label: string; value: string; set: (value: string) => void }) {
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input id={id} value={value} placeholder={label} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(event) => set(event.target.value)} />
    </>
  )
}

function KeyField({ label, name, value, set }: { label: string; name: string; value: string; set: (value: string) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
      <Input id={id} type="password" autoComplete="off" value={value} onChange={(event) => set(event.target.value)} />
      <span className="font-mono text-[11.5px] text-secondary-ink" aria-hidden="true">
        {name}
      </span>
    </div>
  )
}

function CatalogRow({ entry, title, pick }: { entry: MCPCatalogEntry; title: string; pick: () => void }) {
  /** What it asks of you before it works. */
  const needs = entry.requiredEnv.length > 0 ? 'Needs a key' : entryUsesSignIn(entry) ? 'Needs sign-in' : null
  return (
    <button
      type="button"
      onClick={pick}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-2 text-left outline-none hover:bg-selection focus-visible:bg-selection"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px] text-ink">{title}</span>
        <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{entry.description}</span>
        {needs && <span className="text-[12px] text-secondary-ink">{needs}</span>}
      </span>
      {entry.installed && <span className="text-[12px] text-secondary-ink">Added</span>}
      <ChevronRight className="size-3 text-secondary-ink" aria-hidden="true" />
    </button>
  )
}
