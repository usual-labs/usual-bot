/** What the form for a vault item holds, apart from how it's drawn: the phone's app fills the same one. */
import { type IdentifierType, VaultDraft, type VaultItem, type VaultKind } from '@/model/vault/vaultItem'

/** Everything it holds, cleared in one go. */
export const blankForm = {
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

export type VaultForm = typeof blankForm

export function vaultDraftOf(kind: VaultKind, form: VaultForm): VaultDraft {
  if (kind === 'login') return VaultDraft.login(form)
  if (kind === 'payment') return VaultDraft.payment(form)
  return VaultDraft.address(form)
}

/** What it starts with for a saved item: what the list shows of it, and no secret. */
export function startingForm(item: VaultItem | undefined): VaultForm {
  if (!item) return blankForm
  const type = item.identifierType
  return {
    ...blankForm,
    label: item.label,
    origin: item.origin ?? '',
    identifierType: type === 'phone' || type === 'username' ? type : 'email',
    identifier: item.identifier ?? ''
  }
}
