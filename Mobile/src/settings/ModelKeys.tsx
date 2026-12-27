/** Providers that take an API key: the ones Hermes has, and a field for another. A key is checked before Hermes saves it, never shown again and never kept here. */
import { useState } from 'react'
import type { ModelKey, ModelSetup } from '@/model/setup/modelSetup'
import { removeKey, saveKey } from '@/model/setup/modelSetupChanges'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { RowButton } from '../kit/more'
import { Group, LinkRow, Picker, Row } from '../kit/rows'
import { SecretRow } from '../kit/typed'

export function Keys({ setup, keys, online }: { setup: ModelSetup; keys: ModelKey[]; online: boolean }) {
  const [adding, setAdding] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const unset = keys.filter((key) => !key.isSet)
  const key = unset.find((row) => row.name === adding) ?? null
  const isChecking = key !== null && setup.checking.has(key.name)
  const choose = (name: string) => {
    setAdding(name)
    setValue('')
  }
  const save = async () => {
    if (!key || !value.trim() || isChecking || !online) return
    const saved = await saveKey(setup, value, key)
    watch('key.saved', { ok: saved })
    if (!saved) return
    setValue('')
    setAdding(null)
  }
  const remove = async (row: ModelKey) => {
    if (await confirm({ title: `Remove the ${row.providerName} key from Hermes?`, message: 'Bots that use it stop replying.', action: 'Remove', destructive: true })) await removeKey(setup, row)
  }
  return (
    <Group title="API Keys" footer="Hermes checks each key with the provider before saving it.">
      {keys
        .filter((row) => row.isSet)
        .map((row) => (
          <Row key={row.name} label={row.providerName} detail="Key saved" trailing={<RowButton title="Remove…" label={`Remove the ${row.providerName} key`} tone="danger" disabled={!online} onPress={() => void remove(row)} />} />
        ))}
      {setup.checksKeys && unset.length > 0 && <Picker label="Add a key for" value={adding} placeholder="Choose…" options={unset.map((row) => ({ value: row.name, label: row.providerName }))} onChange={choose} />}
      {key && <SecretRow label={`${key.providerName} API key`} placeholder={`Paste the ${key.providerName} key`} value={value} onChangeText={setValue} editable={!isChecking} returnKeyType="done" onSubmitEditing={() => void save()} />}
      {key && <Row label={isChecking ? 'Checking…' : 'Check and Save'} tone="accent" isBusy={isChecking} disabled={!value.trim() || isChecking || !online} onPress={() => void save()} />}
      {key?.page && !setup.isDemo && <LinkRow label="Get a Key" href={key.page} />}
    </Group>
  )
}
