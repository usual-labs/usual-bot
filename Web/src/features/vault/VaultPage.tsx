/**
 * Port of UsualUI/Profile/VaultView.swift: what the Bot can sign in with. Saved items as metadata,
 * and the password managers on the gateway's machine. Secrets go in here but never come back out.
 *
 * Registered as the profile's Vault page, after Apps, as the Mac lists it.
 */
import { CreditCard, KeyRound, MapPin, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { registerProfilePage, type ProfilePageProps } from '@/features/profile/extensions'
import { countWords } from '@/features/profile/ProfileRows'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileSection, RowSwitch } from '@/features/profile/ProfileParts'
import { VaultAddSheet, VaultUnlockSheet } from '@/features/vault/VaultAddSheet'
import { useModel } from '@/model/observable'
import { addedAt, isRemovable, type VaultItem, type VaultKind, type VaultSource } from '@/model/vault/vaultItem'
import { isEditable } from '@/model/vault/vaultEdit'
import { editingNeedsUpdate, type VaultList } from '@/model/vault/VaultList'
import { gatewayVaults } from '@/model/vault/vaults'

/** Which of the saved items show. */
type Filter = 'all' | 'logins' | 'cards' | 'addresses'

const filters: Array<{ id: Filter; title: string; empty: string }> = [
  { id: 'all', title: 'All', empty: 'Nothing saved yet. Add something with +.' },
  { id: 'logins', title: 'Logins', empty: 'No logins yet. Add one with +.' },
  { id: 'cards', title: 'Cards', empty: 'No cards yet. Add one with +.' },
  { id: 'addresses', title: 'Addresses', empty: 'No addresses yet. Add one with +.' }
]

function includes(filter: Filter, item: VaultItem): boolean {
  if (filter === 'cards') return item.kind === 'payment'
  if (filter === 'addresses') return item.kind === 'address'
  // As the row's icon does, anything else counts as a login.
  if (filter === 'logins') return item.kind !== 'payment' && item.kind !== 'address'
  return true
}

function iconOf(item: VaultItem): LucideIcon {
  return item.kind === 'payment' ? CreditCard : item.kind === 'address' ? MapPin : KeyRound
}

/** Who you sign in as and where, or failing that when it was saved. */
export function itemDetails(item: VaultItem): string {
  const parts = [item.identifier, item.origin?.replace(/^https?:\/\//u, '')].filter((part): part is string => !!part)
  if (item.hasOtp) parts.push('2FA codes')
  const added = addedAt(item)
  if (!parts.length && added !== null) parts.push(`Added ${new Date(added).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`)
  return parts.join(' · ')
}

export function VaultPage({ gateway, contact }: ProfilePageProps) {
  const list = useModel(gatewayVaults(gateway).vault(contact))
  const online = gateway.linkState.kind === 'online'
  const [adding, setAdding] = useState<VaultKind | null>(null)
  const [unlocking, setUnlocking] = useState<VaultSource | null>(null)
  const [removing, setRemoving] = useState<VaultItem | null>(null)
  const [editing, setEditing] = useState<VaultItem | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const agentName = contact.name

  useEffect(() => {
    void list.refresh().then(() => list.checkEditing())
  }, [list, online])

  const shown = list.items.filter((item) => includes(filter, item))
  const footnote = `${agentName} signs in with these without seeing the passwords. They stay on the gateway, encrypted.`
  const offline = !online && !gateway.isDemo ? 'You’re offline. The vault can be changed once the gateway is back.' : null

  return (
    <ProfileForm>
      <ProfileSection title="Saved" action={<NewItemMenu disabled={list.phase !== 'ready' || offline !== null} add={setAdding} />} footer={list.managers.length ? undefined : footnote}>
        {list.phase === 'loading' && <ProfileLoading label="Loading the vault" />}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            <div className="flex min-h-11 items-center gap-3 px-3.5 py-1.5">
              <span className="flex-1 text-[14px] text-ink" id="vault-filter">
                Show
              </span>
              <Select value={filter} onValueChange={(value) => setFilter(value as Filter)}>
                <SelectTrigger size="sm" aria-labelledby="vault-filter" className="min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-floating shadow-float">
                  {filters.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.title} ({list.items.filter((item) => includes(option.id, item)).length})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {shown.length === 0 && <ProfileNote>{filters.find((option) => option.id === filter)?.empty}</ProfileNote>}
            {shown.map((item) => (
              <ItemRow
                key={`${item.backend}:${item.id}`}
                item={item}
                sources={list.sources}
                // Only once Hermes has shown it has `vault.update`, and not while offline.
                edit={isEditable(item) && list.editing === 'available' && !offline ? () => setEditing(item) : null}
                remove={offline ? null : () => setRemoving(item)}
              />
            ))}
            {offline && <ProfileNote>{offline}</ProfileNote>}
            {list.problem && !adding && !unlocking && !editing ? (
              <ProfileNote tone="danger">{list.problem}</ProfileNote>
            ) : (
              list.editing === 'needsUpdate' && list.items.some(isEditable) && <ProfileNote>{editingNeedsUpdate}</ProfileNote>
            )}
          </>
        )}
      </ProfileSection>
      {list.phase === 'ready' && list.managers.length > 0 && (
        <ProfileSection title="Password managers" footer={footnote}>
          {list.managers.map((source) => (
            <SourceRow key={source.name} source={source} list={list} unlock={() => setUnlocking(source)} disabled={offline !== null} />
          ))}
        </ProfileSection>
      )}
      {adding && <VaultAddSheet list={list} kind={adding} close={() => setAdding(null)} />}
      {editing && <VaultAddSheet key={editing.id} list={list} kind={editing.kind as VaultKind} editing={editing} close={() => setEditing(null)} />}
      {unlocking && <VaultUnlockSheet list={list} source={unlocking} close={() => setUnlocking(null)} />}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{removing?.label}”?</AlertDialogTitle>
            <AlertDialogDescription>{agentName} won’t be able to use it any more. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && void list.remove(removing)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ProfileForm>
  )
}

/** New Item: a login, a card or an address. */
function NewItemMenu({ disabled, add }: { disabled: boolean; add: (kind: VaultKind) => void }) {
  const chosen = useRef<VaultKind | null>(null)
  const items: [VaultKind, string, LucideIcon][] = [
    ['login', 'Login', KeyRound],
    ['payment', 'Card', CreditCard],
    ['address', 'Address', MapPin]
  ]
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" className="text-secondary-ink" aria-label="New Item" disabled={disabled}>
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>New Item</TooltipContent>
      </Tooltip>
      {/* The sheet opens once the menu has given focus back to its button: opened sooner, the menu's
          focus trap takes it from the sheet's first field. Closing the sheet then returns it there. */}
      <DropdownMenuContent
        align="end"
        className="min-w-40 bg-floating shadow-float"
        onCloseAutoFocus={() => {
          const kind = chosen.current
          chosen.current = null
          if (kind) queueMicrotask(() => add(kind))
        }}
      >
        {items.map(([kind, title, Icon]) => (
          <DropdownMenuItem key={kind} onSelect={() => (chosen.current = kind)}>
            <Icon aria-hidden="true" />
            {title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ItemRow({ item, sources, edit, remove }: { item: VaultItem; sources: VaultSource[]; edit: (() => void) | null; remove: (() => void) | null }) {
  const Icon = iconOf(item)
  const details = itemDetails(item)
  // The manager's name when the gateway reports it.
  const manager = sources.find((source) => source.name === item.backend)?.displayName ?? item.backend
  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2">
      <Icon className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[14px] text-ink">{item.label}</span>
        {details && <span className="line-clamp-2 text-[12.5px] break-words text-secondary-ink">{details}</span>}
      </span>
      {edit && <IconButton label={`Edit ${item.label}`} icon={Pencil} look="plain" size={28} className="text-secondary-ink" onClick={edit} />}
      {isRemovable(item) ? (
        <IconButton label={`Remove ${item.label}`} icon={Trash2} look="plain" size={28} className="text-secondary-ink" disabled={!remove} onClick={() => remove?.()} />
      ) : (
        <span className="shrink-0 text-[12.5px] text-secondary-ink">{manager}</span>
      )}
    </div>
  )
}

function SourceRow({ source, list, unlock, disabled }: { source: VaultSource; list: VaultList; unlock: () => void; disabled: boolean }) {
  const status = !source.installed ? 'Not installed on the gateway' : !source.enabled ? 'Off' : source.unlocked ? 'Unlocked' : 'Locked'
  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate text-[14px] ${source.installed ? 'text-ink' : 'text-secondary-ink'}`}>{source.displayName}</span>
        <span className="text-[12.5px] text-secondary-ink">{status}</span>
      </span>
      {source.installed && source.enabled && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-[12.5px]"
          disabled={disabled}
          aria-label={`${source.unlocked ? 'Lock' : 'Unlock'} ${source.displayName}`}
          onClick={() => (source.unlocked ? void list.lock(source) : unlock())}
        >
          {source.unlocked ? 'Lock' : 'Unlock'}
        </Button>
      )}
      <RowSwitch label={source.displayName} checked={source.enabled} onChange={(on) => void list.setEnabled(on, source)} disabled={!source.installed || disabled} />
    </div>
  )
}

/** The Vault row's count: nothing until the list has loaded, so a count is never a guess. */
function useVaultCount({ gateway, contact }: ProfilePageProps): string | null {
  const list = useModel(gatewayVaults(gateway).vault(contact))
  return list.phase === 'ready' ? countWords(list.items.length) : null
}

registerProfilePage({
  id: 'vault',
  title: 'Vault',
  icon: KeyRound,
  after: 'apps',
  useValue: useVaultCount,
  load: ({ gateway, contact }) => void gatewayVaults(gateway).vault(contact).refresh(),
  render: (props) => <VaultPage {...props} />
})
