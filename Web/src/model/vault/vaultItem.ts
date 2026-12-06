/**
 * Port of HermesKit/Vault/VaultItem.swift: one saved item as the gateway lists it (metadata only),
 * where logins can come from, and a new item on its way to `vault.add`.
 */
import { bool, field, rows, str } from '@/gateway/json'

/** One saved item as the gateway lists it: metadata only. The list never carries a secret, and this type has nowhere to put one. */
export interface VaultItem {
  id: string
  /** `login`, `payment` or `address`. */
  kind: string
  label: string
  origin: string | null
  /** When it was saved, as the gateway wrote it. */
  createdAt: string | null
  /** The email, phone or username of a login. Visible to the Bot by design. */
  identifier: string | null
  identifierType: string | null
  /** A saved authenticator key: the gateway makes 2FA codes itself. */
  hasOtp: boolean
  /** `local`, or the password manager the item lives in. */
  backend: string
}

/** Only items in the Hermes vault can be removed; a manager's stay in the manager. */
export function isRemovable(item: VaultItem): boolean {
  return item.backend === 'local'
}

/** When it was saved, in ms, if the gateway's date reads. */
export function addedAt(item: VaultItem): number | null {
  if (!item.createdAt) return null
  const time = Date.parse(item.createdAt)
  return Number.isNaN(time) ? null : time
}

/** `vault.list`'s `items`. */
export function parseVaultItems(result: unknown): VaultItem[] | null {
  const items = field(result, 'items')
  if (!Array.isArray(items)) return null
  return rows(items).flatMap((row) => {
    const id = str(field(row, 'id'))
    const kind = str(field(row, 'kind'))
    if (id === undefined || kind === undefined) return []
    return [
      {
        id,
        kind,
        label: str(field(row, 'label')) ?? '',
        origin: str(field(row, 'origin')) ?? null,
        createdAt: str(field(row, 'created_at')) ?? null,
        identifier: str(field(row, 'identifier')) ?? null,
        identifierType: str(field(row, 'identifier_type')) ?? null,
        hasOtp: bool(field(row, 'has_otp')) ?? false,
        backend: str(field(row, 'backend')) ?? 'local'
      }
    ]
  })
}

/** Where logins can come from: the Hermes vault, or a password manager on the gateway's machine. */
export interface VaultSource {
  /** `local`, `bitwarden` or `onepassword`. */
  name: string
  displayName: string
  enabled: boolean
  /** A password manager, which needs its master password. */
  needsUnlock: boolean
  unlocked: boolean
  /** Its command-line tool is on the gateway's machine. */
  installed: boolean
}

/** `vault.sources`'s `sources`. */
export function parseVaultSources(result: unknown): VaultSource[] | null {
  const sources = field(result, 'sources')
  if (!Array.isArray(sources)) return null
  return rows(sources).flatMap((row) => {
    const name = str(field(row, 'name'))
    if (name === undefined) return []
    return [
      {
        name,
        displayName: str(field(row, 'display_name')) ?? name,
        enabled: bool(field(row, 'enabled')) ?? false,
        needsUnlock: bool(field(row, 'needs_unlock')) ?? false,
        unlocked: bool(field(row, 'unlocked')) ?? false,
        installed: bool(field(row, 'installed')) ?? false
      }
    ]
  })
}

export type VaultKind = 'login' | 'payment' | 'address'
export type IdentifierType = 'email' | 'phone' | 'username'

/**
 * A new item on its way to `vault.add`, in the field names the vault expects. Its `toString` names
 * only the kind, so it can't end up in a log by accident.
 */
export class VaultDraft {
  private constructor(
    readonly kind: VaultKind,
    readonly label: string,
    readonly origin: string | null,
    /** @internal What's secret, without the blanks. */
    readonly secret: Readonly<Record<string, string>>
  ) {}

  private static make(kind: VaultKind, label: string, origin: string | null, secret: Record<string, string>): VaultDraft {
    const kept = Object.fromEntries(Object.entries(secret).filter(([, value]) => value.trim() !== ''))
    return new VaultDraft(kind, label.trim(), origin, kept)
  }

  /** `origin` may be a bare host, which is taken as `https`. */
  static login(fields: { label: string; origin: string; identifierType: IdentifierType; identifier: string; password: string; authenticatorKey?: string }): VaultDraft {
    const origin = fields.origin.trim()
    return VaultDraft.make('login', fields.label, origin.includes('://') || origin === '' ? origin : `https://${origin}`, {
      identifier_type: fields.identifierType,
      identifier: fields.identifier.trim(),
      password: fields.password,
      otp_secret: (fields.authenticatorKey ?? '').trim()
    })
  }

  static payment(fields: { label: string; cardNumber: string; cardholder?: string; expMonth: string; expYear: string; cvc: string; postalCode?: string }): VaultDraft {
    return VaultDraft.make('payment', fields.label, null, {
      card_number: fields.cardNumber.replace(/\s+/gu, ''),
      cardholder_name: (fields.cardholder ?? '').trim(),
      exp_month: fields.expMonth.trim(),
      exp_year: fields.expYear.trim(),
      cvc: fields.cvc.trim(),
      billing_postal_code: (fields.postalCode ?? '').trim()
    })
  }

  static address(fields: { label: string; line1: string; line2?: string; city: string; state?: string; postalCode: string; country: string }): VaultDraft {
    return VaultDraft.make('address', fields.label, null, {
      address_line1: fields.line1.trim(),
      address_line2: (fields.line2 ?? '').trim(),
      city: fields.city.trim(),
      state: (fields.state ?? '').trim(),
      postal_code: fields.postalCode.trim(),
      country: fields.country.trim()
    })
  }

  /** Everything `vault.add` would otherwise refuse. */
  get isComplete(): boolean {
    if (this.label === '') return false
    const has = (keys: string[]) => keys.every((key) => this.secret[key] !== undefined)
    if (this.kind === 'login') return this.hasOrigin && has(['identifier', 'password'])
    if (this.kind === 'payment') return has(['card_number', 'exp_month', 'exp_year', 'cvc'])
    return has(['address_line1', 'city', 'postal_code', 'country'])
  }

  /** The vault binds a login to a site, so the site has to be a real web address. */
  private get hasOrigin(): boolean {
    if (!this.origin) return false
    try {
      const url = new URL(this.origin)
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
    } catch {
      return false
    }
  }

  /** The values to keep out of any error text. */
  get secretValues(): string[] {
    return Object.entries(this.secret)
      .filter(([key]) => key !== 'identifier_type')
      .map(([, value]) => value)
  }

  /** `vault.add`'s params, less the profile. */
  get params(): Record<string, unknown> {
    const params: Record<string, unknown> = { kind: this.kind, label: this.label, secret: { ...this.secret } }
    if (this.origin !== null) params.origin = this.origin
    return params
  }

  toString(): string {
    return `VaultDraft(${this.kind})`
  }

  toJSON(): string {
    return this.toString()
  }
}
