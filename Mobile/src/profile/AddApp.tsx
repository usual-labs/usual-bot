/** New App: one from Hermes's catalog with the keys it asks for, or one you describe. Keys and tokens live only in this sheet and go to the gateway when you add. */
import { useEffect, useState } from 'react'
import { catalogTitle, draftHasSecret, draftIsComplete, emptyServerDraft, entryUsesSignIn, type MCPCatalogEntry, type MCPServerDraft } from '@/model/apps/mcpServer'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { Form } from '../kit/Form'
import { Segments, UnencryptedConsent } from '../kit/more'
import { usePages } from '../kit/pages'
import { Busy, Foot, Group, Note, Row, TextRow } from '../kit/rows'
import { SecretRow } from '../kit/typed'

/** `done` closes the sheet, with a new app's name when it wants signing in next. */
export function AddApp({ list: shared, connectorNames, done }: { list: MCPServerList; connectorNames: ReadonlyMap<string, string>; done: (signInNext?: string) => void }) {
  const list = useModel(shared)
  const pages = usePages()
  const [picked, setPicked] = useState<'catalog' | 'custom'>('catalog')
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<MCPServerDraft>(emptyServerDraft)
  const [isAdding, setAdding] = useState(false)
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  useEffect(() => {
    shared.clearMessages()
    void shared.loadCatalog()
  }, [shared])
  // Hermes 1.0 has no catalog.
  const source = list.catalogRemoved ? 'custom' : picked
  const needsConsent = source === 'custom' && list.isUnencrypted && draftHasSecret(draft)
  const add = async () => {
    setAdding(true)
    const isAdded = await list.add(draft, allowsUnencrypted)
    watch('app.added', { kind: draft.kind, ok: isAdded })
    setAdding(false)
    if (isAdded) done(draft.kind === 'web' && draft.auth === 'signIn' ? draft.name.trim() : undefined)
  }
  const title = (entry: MCPCatalogEntry) => catalogTitle(entry, connectorNames)
  const query = search.trim().toLowerCase()
  const shown = list.catalog.filter((entry) => !query || [entry.name, title(entry), entry.description].some((text) => text.toLowerCase().includes(query)))
  const open = (entry: MCPCatalogEntry) => pages.push({ title: title(entry), name: 'catalog_app', render: () => <CatalogApp list={list} entry={entry} done={done} /> })
  return (
    <Form action={source === 'custom' ? { title: 'Add', isEnabled: draftIsComplete(draft) && (!needsConsent || allowsUnencrypted), run: () => void add() } : null} isBusy={isAdding} problem={source === 'custom' ? list.problem : null}>
      {list.catalogPhase !== 'loading' && !list.catalogRemoved && (
        <Segments
          label="Add from"
          value={source}
          options={[
            { value: 'catalog', label: 'Catalog' },
            { value: 'custom', label: 'Custom' }
          ]}
          onChange={setPicked}
        />
      )}
      {source === 'catalog' ? (
        <>
          <Group>
            <TextRow label="Search the catalog" isHidden value={search} placeholder="Search the catalog" clearButtonMode="while-editing" returnKeyType="search" onChangeText={setSearch} />
          </Group>
          <Group>
            {list.catalogPhase === 'loading' && <Busy label="Loading the catalog…" />}
            {list.catalogPhase === 'failed' && <Note tone="danger">{`Couldn’t load the catalog: ${list.catalogFailure}`}</Note>}
            {list.catalogPhase === 'ready' && shown.length === 0 && <Note>Nothing matches. Try Custom.</Note>}
            {list.catalogPhase === 'ready' &&
              shown.map((entry) => {
                const needs = entry.requiredEnv.length > 0 ? 'Needs a key' : entryUsesSignIn(entry) ? 'Needs sign-in' : null
                return <Row key={entry.name} label={title(entry)} detail={[entry.description, needs].filter(Boolean).join('\n')} detailLines={3} value={entry.installed ? 'Added' : undefined} opens onPress={() => open(entry)} />
              })}
          </Group>
        </>
      ) : (
        <Custom draft={draft} onChange={setDraft} />
      )}
      {needsConsent && (
        <Group>
          <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />
        </Group>
      )}
    </Form>
  )
}

function CatalogApp({ list: shared, entry, done }: { list: MCPServerList; entry: MCPCatalogEntry; done: (signInNext?: string) => void }) {
  const list = useModel(shared)
  const [values, setValues] = useState<Record<string, string>>({})
  const [isAdding, setAdding] = useState(false)
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const needsConsent = list.isUnencrypted && Object.values(values).some((value) => value !== '')
  const isComplete = entry.requiredEnv.every((key) => !key.required || (values[key.name] ?? '') !== '')
  const add = async () => {
    setAdding(true)
    const isAdded = await list.install(entry, values, allowsUnencrypted)
    watch('app.added', { kind: 'catalog', ok: isAdded })
    setAdding(false)
    if (isAdded) done(entryUsesSignIn(entry) ? entry.name : undefined)
  }
  const notes = [
    entryUsesSignIn(entry) && 'After adding it, sign in with its provider in your browser.',
    entry.needsInstall && 'The gateway fetches and builds it first, which can take a few minutes.',
    entry.installed && 'It’s already added. Adding it again replaces its settings.'
  ].filter(Boolean)
  return (
    <Form action={{ title: 'Add', isEnabled: isComplete && (!needsConsent || allowsUnencrypted), run: () => void add() }} isBusy={isAdding} problem={list.problem}>
      <Group footer={notes.join('\n') || undefined}>
        <Note tone="ink">{entry.description}</Note>
        {(entry.url ?? entry.command) && <Note>{entry.url ? `Connects to ${entry.url}` : `Runs ${entry.command} on the gateway’s machine`}</Note>}
      </Group>
      {entry.requiredEnv.map((key) => (
        <Group key={key.name} title={key.required ? (key.prompt ?? key.name) : `${key.prompt ?? key.name} (optional)`}>
          <SecretRow label={key.prompt ?? key.name} placeholder={key.name} value={values[key.name] ?? ''} onChangeText={(value) => setValues({ ...values, [key.name]: value })} />
        </Group>
      ))}
      {entry.requiredEnv.length > 0 && <Foot>Keys go to the gateway and are saved there. This iPhone doesn’t keep them.</Foot>}
      {needsConsent && (
        <Group>
          <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />
        </Group>
      )}
    </Form>
  )
}

function Custom({ draft, onChange }: { draft: MCPServerDraft; onChange: (draft: MCPServerDraft) => void }) {
  const set = (fields: Partial<MCPServerDraft>) => onChange({ ...draft, ...fields })
  return (
    <>
      <Segments
        label="Kind"
        value={draft.kind}
        options={[
          { value: 'web', label: 'Web Address' },
          { value: 'program', label: 'Program' }
        ]}
        onChange={(kind) => set({ kind })}
      />
      <Group footer={draft.kind === 'program' ? 'The gateway runs this program on its machine, with Hermes’s permissions. Add only one you trust.' : undefined}>
        <TextRow label="Name" value={draft.name} placeholder="docs" onChangeText={(name) => set({ name })} />
        {draft.kind === 'web' && <TextRow label="Address" value={draft.url} placeholder="https://example.com/mcp" keyboardType="url" onChangeText={(url) => set({ url })} />}
        {draft.kind === 'program' && <TextRow label="Command" value={draft.command} placeholder="npx" onChangeText={(command) => set({ command })} />}
        {draft.kind === 'program' && <TextRow label="Arguments" value={draft.arguments} placeholder="Separated by spaces" onChangeText={(text) => set({ arguments: text })} />}
      </Group>
      {draft.kind === 'web' && (
        <Group title="Sign-In" footer={draft.auth === 'token' ? 'The token goes to the gateway and is saved there. This iPhone doesn’t keep it.' : draft.auth === 'signIn' ? 'After adding it, sign in with its provider in your browser.' : undefined}>
          <Row label="None" isOn={draft.auth === 'none'} onPress={() => set({ auth: 'none' })} />
          <Row label="Token" isOn={draft.auth === 'token'} onPress={() => set({ auth: 'token' })} />
          <Row label="Provider Page" isOn={draft.auth === 'signIn'} onPress={() => set({ auth: 'signIn' })} />
          {draft.auth === 'token' && <SecretRow label="Token" value={draft.token} onChangeText={(token) => set({ token })} />}
        </Group>
      )}
    </>
  )
}
