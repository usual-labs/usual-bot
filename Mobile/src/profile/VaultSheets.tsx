/** Saving a login, card or address for the Bot, changing a saved one, and unlocking a password manager. What's typed lives only in the sheet; a secret that's saved never comes back into it. */
import { useEffect, useState } from 'react'
import { startingForm, type VaultForm, vaultDraftOf } from '@/features/vault/vaultForm'
import { useModel } from '@/model/observable'
import { VaultEdit } from '@/model/vault/vaultEdit'
import type { VaultItem, VaultKind, VaultSource } from '@/model/vault/vaultItem'
import type { VaultList } from '@/model/vault/VaultList'
import { watch } from '@/model/watch/watch'
import { Form } from '../kit/Form'
import { Segments, UnencryptedConsent } from '../kit/more'
import { Group, TextRow } from '../kit/rows'
import { SecretRow } from '../kit/typed'

/** `item` is the saved one being changed; without it, a new one. */
export function VaultItemSheet({ list: shared, kind: first, item, close }: { list: VaultList; kind: VaultKind; item?: VaultItem; close: () => void }) {
  const list = useModel(shared)
  const [kind, setKind] = useState(first)
  const [form, setForm] = useState(() => startingForm(item))
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const [isSaving, setSaving] = useState(false)
  useEffect(() => () => shared.clearProblem(), [shared])
  const draft = vaultDraftOf(kind, form)
  // Only what changed goes.
  const edit = item ? new VaultEdit(item, draft) : null
  const needsConsent = list.isUnencrypted && (edit?.carriesSecret ?? true)
  const save = async () => {
    setSaving(true)
    const isSaved = edit ? await list.update(edit, allowsUnencrypted) : await list.add(draft, allowsUnencrypted)
    watch('vault.saved', { kind, new: !item, ok: isSaved })
    setSaving(false)
    if (isSaved) close()
  }
  const plain = (label: string, key: keyof VaultForm, more: Partial<Parameters<typeof TextRow>[0]> = {}) => <TextRow key={key} label={label} isHidden placeholder={label} autoComplete="off" value={form[key]} onChangeText={(value) => setForm({ ...form, [key]: value })} {...more} />
  const words = { autoCapitalize: 'words' } as const
  const secret = (label: string, key: keyof VaultForm, placeholder = label) => <SecretRow key={key} label={label} placeholder={placeholder} value={form[key]} onChangeText={(value) => setForm({ ...form, [key]: value })} />
  return (
    <Form action={{ title: item ? 'Save' : 'Add', isEnabled: (edit?.isComplete ?? draft.isComplete) && (!needsConsent || allowsUnencrypted), run: () => void save() }} isBusy={isSaving} problem={list.problem}>
      {!item && (
        <Segments
          label="Kind"
          value={kind}
          options={[
            { value: 'login', label: 'Login' },
            { value: 'payment', label: 'Card' },
            { value: 'address', label: 'Address' }
          ]}
          onChange={setKind}
        />
      )}
      <Group>{plain('Name', 'label', { autoCapitalize: 'sentences' })}</Group>
      {kind === 'login' && (
        <Segments
          label="Sign in with"
          value={form.identifierType}
          options={[
            { value: 'email', label: 'Email' },
            { value: 'phone', label: 'Phone' },
            { value: 'username', label: 'Username' }
          ]}
          onChange={(identifierType) => setForm({ ...form, identifierType })}
        />
      )}
      <Group footer={item && kind !== 'login' ? 'Leave a field empty to keep what’s saved.' : undefined}>
        {kind === 'login' && [
          plain('Site, like https://example.com', 'origin', { keyboardType: 'url' }),
          plain('Email, phone or username', 'identifier', { keyboardType: form.identifierType === 'email' ? 'email-address' : form.identifierType === 'phone' ? 'phone-pad' : 'default' }),
          secret('Password', 'password', item ? 'Password (leave empty to keep it)' : undefined),
          secret('Authenticator key', 'authenticatorKey', item?.hasOtp ? 'Authenticator key (leave empty to keep it)' : 'Authenticator key (optional)')
        ]}
        {kind === 'payment' && [
          <SecretRow key="cardNumber" label="Card number" keyboardType="number-pad" value={form.cardNumber} onChangeText={(cardNumber) => setForm({ ...form, cardNumber })} />,
          plain('Name on card (optional)', 'cardholder', words),
          plain('Expiry month, MM', 'expMonth', { keyboardType: 'number-pad' }),
          plain('Expiry year, YYYY', 'expYear', { keyboardType: 'number-pad' }),
          <SecretRow key="cvc" label="CVC" keyboardType="number-pad" value={form.cvc} onChangeText={(cvc) => setForm({ ...form, cvc })} />,
          plain('Billing postal code (optional)', 'postalCode')
        ]}
        {kind === 'address' && [
          plain('Address', 'line1', words),
          plain('Address line 2 (optional)', 'line2', words),
          plain('City', 'city', words),
          plain('State or region (optional)', 'state', words),
          plain('Postal code', 'postalCode'),
          plain('Country', 'country', words)
        ]}
      </Group>
      {needsConsent && (
        <Group>
          <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />
        </Group>
      )}
    </Form>
  )
}

export function UnlockSheet({ list: shared, source, close }: { list: VaultList; source: VaultSource; close: () => void }) {
  const list = useModel(shared)
  const [password, setPassword] = useState('')
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const [isSending, setSending] = useState(false)
  useEffect(() => () => shared.clearProblem(), [shared])
  const send = async () => {
    setSending(true)
    const isUnlocked = await list.unlock(source, password, allowsUnencrypted)
    watch('vault.unlocked', { ok: isUnlocked })
    setSending(false)
    if (isUnlocked) close()
  }
  return (
    <Form action={{ title: 'Unlock', isEnabled: password !== '' && (!list.isUnencrypted || allowsUnencrypted), run: () => void send() }} isBusy={isSending} problem={list.problem}>
      <Group footer="It stays unlocked for a while on the gateway. The master password isn’t kept.">
        <SecretRow label="Master password" value={password} onChangeText={setPassword} autoFocus />
      </Group>
      {list.isUnencrypted && (
        <Group>
          <UnencryptedConsent allowed={allowsUnencrypted} onChange={setAllowsUnencrypted} />
        </Group>
      )}
    </Form>
  )
}
