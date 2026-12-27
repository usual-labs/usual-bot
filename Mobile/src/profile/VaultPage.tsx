/** What the Bot can sign in with: saved items, never their secrets, and the password managers on the gateway's machine. */
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { itemDetails } from '@/features/vault/VaultPage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { isEditable } from '@/model/vault/vaultEdit'
import { isRemovable, type VaultItem, type VaultKind, type VaultSource } from '@/model/vault/vaultItem'
import { editingNeedsUpdate, type VaultList } from '@/model/vault/VaultList'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { Menu, type MenuEntry } from '../kit/Menu'
import { SwitchRow, unloaded } from '../kit/more'
import { openSheet, useBar } from '../kit/pages'
import { Group, Note, PageScroll, Picker, Row } from '../kit/rows'
import { icon } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { isOnline, useBot } from './useBot'
import { UnlockSheet, VaultItemSheet } from './VaultSheets'

type Filter = 'all' | 'logins' | 'cards' | 'addresses'
const filters: Array<{ value: Filter; title: string; empty: string }> = [
  { value: 'all', title: 'All', empty: 'Nothing saved yet. Add something with +.' },
  { value: 'logins', title: 'Logins', empty: 'No logins yet. Add one with +.' },
  { value: 'cards', title: 'Cards', empty: 'No cards yet. Add one with +.' },
  { value: 'addresses', title: 'Addresses', empty: 'No addresses yet. Add one with +.' }
]
const kinds: Array<{ kind: VaultKind; title: string; symbol: string }> = [
  { kind: 'login', title: 'Login', symbol: 'key' },
  { kind: 'payment', title: 'Card', symbol: 'creditcard' },
  { kind: 'address', title: 'Address', symbol: 'mappin.and.ellipse' }
]

/** Anything that's neither a card nor an address counts as a login. */
const filterOf = (item: VaultItem): Filter => (item.kind === 'payment' ? 'cards' : item.kind === 'address' ? 'addresses' : 'logins')

export function VaultPage({ gateway, id, list: shared }: { gateway: GatewayModel; id: string; list: VaultList }) {
  const theme = useTheme()
  const list = useModel(shared)
  const name = useBot(gateway, id)?.name ?? 'the Bot'
  const [filter, setFilter] = useState<Filter>('all')
  const online = isOnline(gateway) || gateway.isDemo
  useEffect(() => {
    void shared.refresh().then(() => shared.checkEditing())
  }, [shared, online])
  const canAdd = list.phase === 'ready' && online
  const add = (kind: VaultKind) => openSheet({ title: 'New Item', name: 'vault_new', render: (close) => <VaultItemSheet list={list} kind={kind} close={close} /> })
  useBar({
    headerRight: () => (
      <Menu label="New Item" disabled={!canAdd} entries={kinds.map(({ kind, title, symbol }) => ({ kind: 'item', label: title, icon: icon(symbol), onSelect: () => add(kind) }))}>
        <View style={{ minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Symbol name="plus" size={20} color={canAdd ? theme.ink : theme.secondary} />
        </View>
      </Menu>
    )
  })
  const shown = list.items.filter((item) => filter === 'all' || filterOf(item) === filter)
  const footnote = `${name} signs in with these without seeing the passwords. They stay on the gateway, encrypted.`
  const hasManagers = list.phase === 'ready' && list.managers.length > 0
  const remove = async (item: VaultItem) => {
    if (!(await confirm({ title: `Remove “${item.label}”?`, message: `${name} won’t be able to use it any more. This can’t be undone.`, action: 'Remove', destructive: true }))) return
    watch('vault.removed', { kind: item.kind })
    void list.remove(item)
  }
  const edit = (item: VaultItem) => openSheet({ title: 'Edit Item', name: 'vault_edit', render: (close) => <VaultItemSheet list={list} kind={item.kind as VaultKind} item={item} close={close} /> })
  return (
    <PageScroll>
      <Group title="Saved" footer={hasManagers ? undefined : footnote}>
        {unloaded(list, 'Loading the vault…', () => list.refresh())}
        {list.phase === 'ready' && <Picker label="Show" value={filter} options={filters.map(({ value, title }) => ({ value, label: `${title} (${list.items.filter((item) => value === 'all' || filterOf(item) === value).length})` }))} onChange={setFilter} />}
        {list.phase === 'ready' && shown.length === 0 && <Note>{filters.find((option) => option.value === filter)?.empty}</Note>}
        {list.phase === 'ready' && shown.map((item) => <Item key={`${item.backend}:${item.id}`} item={item} sources={list.sources} edit={online && isEditable(item) && list.editing === 'available' ? () => edit(item) : null} remove={online ? () => void remove(item) : null} />)}
        {!online && <Note>You’re offline. The vault can be changed once the gateway is back.</Note>}
        {list.problem ? <Note tone="danger">{list.problem}</Note> : list.phase === 'ready' && list.editing === 'needsUpdate' && list.items.some(isEditable) && <Note>{editingNeedsUpdate}</Note>}
      </Group>
      {hasManagers && (
        <Group title="Password Managers" footer={footnote}>
          {list.managers.flatMap((source) => managerRows(source, list, online))}
        </Group>
      )}
    </PageScroll>
  )
}

/** Changing and removing it are in its menu. One a manager keeps is changed there. */
function Item({ item, sources, edit, remove }: { item: VaultItem; sources: VaultSource[]; edit: (() => void) | null; remove: (() => void) | null }) {
  const theme = useTheme()
  const symbol = item.kind === 'payment' ? 'creditcard' : item.kind === 'address' ? 'mappin.and.ellipse' : 'key'
  const canRemove = isRemovable(item)
  const entries: MenuEntry[] = []
  if (edit) entries.push({ kind: 'item', label: 'Edit…', icon: icon('pencil'), onSelect: edit })
  if (canRemove) entries.push({ kind: 'item', label: 'Remove…', icon: icon('trash'), destructive: true, disabled: !remove, onSelect: () => remove?.() })
  const manager = sources.find((source) => source.name === item.backend)?.displayName ?? item.backend
  return (
    <Row
      label={item.label}
      detail={itemDetails(item)}
      detailLines={2}
      symbol={symbol}
      value={canRemove ? undefined : manager}
      trailing={
        entries.length > 0 ? (
          <Menu entries={entries} label={`Change ${item.label}`}>
            <View style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}>
              <Symbol name="ellipsis" size={18} color={theme.secondary} />
            </View>
          </Menu>
        ) : undefined
      }
    />
  )
}

function managerRows(source: VaultSource, list: VaultList, online: boolean) {
  const status = !source.installed ? 'Not installed on the gateway' : !source.enabled ? 'Off' : source.unlocked ? 'Unlocked' : 'Locked'
  const unlock = () => openSheet({ title: `Unlock ${source.displayName}`, name: 'vault_unlock', render: (close) => <UnlockSheet list={list} source={source} close={close} /> })
  return [
    <SwitchRow key={source.name} label={source.displayName} detail={status} isOn={source.enabled} disabled={!source.installed || !online} onChange={(isOn) => void list.setEnabled(isOn, source)} />,
    source.installed && source.enabled && <Row key={`${source.name} lock`} label={source.unlocked ? `Lock ${source.displayName}` : `Unlock ${source.displayName}…`} tone="accent" disabled={!online} onPress={() => (source.unlocked ? void list.lock(source) : unlock())} />
  ]
}
