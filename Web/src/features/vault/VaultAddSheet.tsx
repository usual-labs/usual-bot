/**
 * Port of UsualUI/Profile/VaultAddSheet.swift and `VaultUnlockSheet` in VaultView.swift: adding a
 * login, card or address to the Bot's vault, or changing a saved one, and unlocking a password
 * manager. What's typed lives only in the sheet, and goes when it's saved or closed. Editing starts
 * from what the list shows, never a stored secret: a secret field left empty keeps the saved value.
 */
import { useState } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { UnencryptedConsent, VaultSecureField, VaultTextField } from '@/features/vault/VaultFields'
import { useModel } from '@/model/observable'
import { VaultEdit } from '@/model/vault/vaultEdit'
import { type IdentifierType, VaultDraft, type VaultItem, type VaultKind, type VaultSource } from '@/model/vault/vaultItem'
import type { VaultList } from '@/model/vault/VaultList'

/** Everything the form holds, cleared in one go. */
const blank = {
  label: '',
  origin: '',
  identifierType: 'email' as IdentifierType,
  identifier: '',
  password: '',
  authenticatorKey: '',
  cardNumber: '',
  cardholder: '',
  expMonth: '',
  expYear: '',
  cvc: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  country: ''
}

type Typed = typeof blank

function draftOf(kind: VaultKind, form: Typed): VaultDraft {
  if (kind === 'login') return VaultDraft.login(form)
  if (kind === 'payment') return VaultDraft.payment(form)
  return VaultDraft.address(form)
}

/** What the form starts with for a saved item: what the list shows of it, and no secret. */
function startingForm(item: VaultItem | undefined): Typed {
  if (!item) return blank
  const type = item.identifierType
  return {
    ...blank,
    label: item.label,
    origin: item.origin ?? '',
    identifierType: type === 'phone' || type === 'username' ? type : 'email',
    identifier: item.identifier ?? ''
  }
}

/** `editing` is the saved item being changed, which `isEditable` allows; without it, a new item of `kind`. */
export function VaultAddSheet({ list: shared, kind: initial, editing: item, close }: { list: VaultList; kind: VaultKind; editing?: VaultItem; close: () => void }) {
  const list = useModel(shared)
  const [kind, setKind] = useState(initial)
  const [form, setForm] = useState(() => startingForm(item))
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (fields: Partial<Typed>) => setForm({ ...form, ...fields })
  const draft = draftOf(kind, form)
  /** What Save sends to `vault.update`: only what changed. */
  const edit = item ? new VaultEdit(item, draft) : null
  /** A new item always carries a secret; an edit only once one is typed. */
  const sendsSecret = edit?.carriesSecret ?? true
  const canSave = (edit?.isComplete ?? draft.isComplete) && !saving && (!list.isUnencrypted || !sendsSecret || allowsUnencrypted)

  const cancel = () => {
    setForm(blank)
    list.clearProblem()
    close()
  }
  const save = async () => {
    if (!canSave) return
    setSaving(true)
    // A failure keeps the form to fix and try again, unless you cancel.
    const saved = edit ? await list.update(edit, allowsUnencrypted) : await list.add(draft, allowsUnencrypted)
    setSaving(false)
    if (saved) {
      setForm(blank)
      close()
    }
  }

  return (
    <SheetForm
      title={item ? 'Edit Item' : 'New Item'}
      cancel={cancel}
      action={{ title: item ? 'Save' : 'Add', enabled: canSave, perform: () => void save() }}
      busy={saving ? (item ? 'Saving…' : 'Adding…') : null}
    >
      <SheetSection>
        {!item && (
          <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(value) => value && setKind(value as VaultKind)} aria-label="Kind" className="w-full">
            <ToggleGroupItem value="login" className="flex-1">
              Login
            </ToggleGroupItem>
            <ToggleGroupItem value="payment" className="flex-1">
              Card
            </ToggleGroupItem>
            <ToggleGroupItem value="address" className="flex-1">
              Address
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <VaultTextField title="Name" value={form.label} onChange={(label) => set({ label })} autoFocus />
      </SheetSection>
      <SheetSection footer={item && kind !== 'login' ? 'Leave a field empty to keep what’s saved.' : undefined}>
        {kind === 'login' && (
          <>
            <VaultTextField title="Site, like https://example.com" value={form.origin} onChange={(origin) => set({ origin })} isLiteral />
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={form.identifierType}
              onValueChange={(value) => value && set({ identifierType: value as IdentifierType })}
              aria-label="Sign in with"
              className="w-full"
            >
              <ToggleGroupItem value="email" className="flex-1">
                Email
              </ToggleGroupItem>
              <ToggleGroupItem value="phone" className="flex-1">
                Phone
              </ToggleGroupItem>
              <ToggleGroupItem value="username" className="flex-1">
                Username
              </ToggleGroupItem>
            </ToggleGroup>
            <VaultTextField title="Email, phone or username" value={form.identifier} onChange={(identifier) => set({ identifier })} isLiteral />
            <VaultSecureField title="Password" prompt={item ? 'Password (leave empty to keep it)' : undefined} value={form.password} onChange={(password) => set({ password })} />
            <VaultSecureField
              title={item ? 'Authenticator key' : 'Authenticator key (optional)'}
              prompt={item?.hasOtp ? 'Authenticator key (leave empty to keep it)' : item ? 'Authenticator key (optional)' : undefined}
              value={form.authenticatorKey}
              onChange={(authenticatorKey) => set({ authenticatorKey })}
            />
          </>
        )}
        {kind === 'payment' && (
          <>
            <VaultSecureField title="Card number" value={form.cardNumber} onChange={(cardNumber) => set({ cardNumber })} />
            <VaultTextField title="Name on card (optional)" value={form.cardholder} onChange={(cardholder) => set({ cardholder })} />
            <div className="grid grid-cols-3 gap-2">
              <VaultTextField title="MM" value={form.expMonth} onChange={(expMonth) => set({ expMonth })} isLiteral />
              <VaultTextField title="YYYY" value={form.expYear} onChange={(expYear) => set({ expYear })} isLiteral />
              <VaultSecureField title="CVC" value={form.cvc} onChange={(cvc) => set({ cvc })} />
            </div>
            <VaultTextField title="Billing postal code (optional)" value={form.postalCode} onChange={(postalCode) => set({ postalCode })} isLiteral />
          </>
        )}
        {kind === 'address' && (
          <>
            <VaultTextField title="Address" value={form.line1} onChange={(line1) => set({ line1 })} />
            <VaultTextField title="Address line 2 (optional)" value={form.line2} onChange={(line2) => set({ line2 })} />
            <VaultTextField title="City" value={form.city} onChange={(city) => set({ city })} />
            <VaultTextField title="State or region (optional)" value={form.state} onChange={(state) => set({ state })} />
            <VaultTextField title="Postal code" value={form.postalCode} onChange={(postalCode) => set({ postalCode })} isLiteral />
            <VaultTextField title="Country" value={form.country} onChange={(country) => set({ country })} />
          </>
        )}
      </SheetSection>
      {list.isUnencrypted && sendsSecret && <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />}
      {list.problem && (
        <p className="text-[13px] text-danger" role="alert">
          {list.problem}
        </p>
      )}
    </SheetForm>
  )
}

/** Asks for a password manager's master password from the Vault page. */
export function VaultUnlockSheet({ list: shared, source, close }: { list: VaultList; source: VaultSource; close: () => void }) {
  const list = useModel(shared)
  const [password, setPassword] = useState('')
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const [sending, setSending] = useState(false)
  const canSend = password !== '' && !sending && (!list.isUnencrypted || allowsUnencrypted)

  const cancel = () => {
    setPassword('')
    list.clearProblem()
    close()
  }
  const send = async () => {
    if (!canSend) return
    setSending(true)
    // A failure leaves the password for another try, unless you cancel.
    const unlocked = await list.unlock(source, password, allowsUnencrypted)
    setSending(false)
    if (unlocked) {
      setPassword('')
      close()
    }
  }

  return (
    <SheetForm title={`Unlock ${source.displayName}`} cancel={cancel} action={{ title: 'Unlock', enabled: canSend, perform: () => void send() }} busy={sending ? 'Unlocking…' : null}>
      <SheetSection footer="It stays unlocked for a while on the gateway. The master password isn’t kept.">
        <VaultSecureField title="Master password" value={password} onChange={setPassword} autoFocus />
      </SheetSection>
      {list.isUnencrypted && <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />}
      {list.problem && (
        <p className="text-[13px] text-danger" role="alert">
          {list.problem}
        </p>
      )}
    </SheetForm>
  )
}
