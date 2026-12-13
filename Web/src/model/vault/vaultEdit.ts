/**
 * Port of HermesKit/Vault/VaultEdit.swift: changes to a saved item on their way to `vault.update`
 * (Hermes 1.0), holding only what differs from the item. The page never has a stored secret to
 * compare, so a secret field left empty is left out and Hermes keeps the saved value. Its
 * `toString` names only the item, so its values can't end up in a log by accident.
 */
import { isRemovable, type VaultDraft, type VaultItem } from '@/model/vault/vaultItem'

/** Kinds the edit form knows. */
const editableKinds = new Set(['login', 'payment', 'address'])

/** Hermes 1.0 can change an item in its own vault, of a kind the edit form knows. */
export function isEditable(item: VaultItem): boolean {
  return isRemovable(item) && editableKinds.has(item.kind)
}

export class VaultEdit {
  readonly id: string
  /** @internal The new name, or `null` to keep it. */
  readonly label: string | null
  /** @internal The new site, or `null` to keep it. */
  readonly origin: string | null
  /** @internal What's secret and typed, without the blanks or what matches the item. */
  readonly secret: Readonly<Record<string, string>>
  private readonly isValid: boolean

  /** `draft` is the edit form as it stands, built the way a new item's form is. */
  constructor(item: VaultItem, draft: VaultDraft) {
    this.id = item.id
    this.label = draft.label === item.label ? null : draft.label
    const secret: Record<string, string> = { ...draft.secret }
    if (draft.kind === 'login') {
      const origin = draft.origin ?? ''
      this.origin = origin === (item.origin ?? '') ? null : origin
      if (secret.identifier === item.identifier) delete secret.identifier
      // The form starts on Email when the item doesn't say.
      if (secret.identifier_type === (item.identifierType ?? 'email')) delete secret.identifier_type
      this.isValid = draft.label !== '' && draft.hasOrigin && draft.secret.identifier !== undefined
    } else {
      this.origin = null
      this.isValid = draft.label !== ''
    }
    this.secret = secret
  }

  /** Something changed, and nothing Hermes would refuse. */
  get isComplete(): boolean {
    return this.isValid && (this.label !== null || this.origin !== null || Object.keys(this.secret).length > 0)
  }

  /** Sends a secret, not only a name, site or username, so a plain `http` gateway needs your say-so. */
  get carriesSecret(): boolean {
    return Object.keys(this.secret).some((key) => key !== 'identifier' && key !== 'identifier_type')
  }

  /** The values to keep out of any error text. */
  get secretValues(): string[] {
    return Object.entries(this.secret)
      .filter(([key]) => key !== 'identifier_type')
      .map(([, value]) => value)
  }

  /** `vault.update`'s params, less the profile. */
  get params(): Record<string, unknown> {
    const params: Record<string, unknown> = { id: this.id }
    if (this.label !== null) params.label = this.label
    if (this.origin !== null) params.origin = this.origin
    if (Object.keys(this.secret).length > 0) params.secret = { ...this.secret }
    return params
  }

  toString(): string {
    return `VaultEdit(${this.id})`
  }

  toJSON(): string {
    return this.toString()
  }
}
