/**
 * Port of HermesKit/Vault/VaultList.swift: one Bot's credential vault on the gateway, what's saved
 * as metadata, and its password managers. Every call names the profile: without it the gateway
 * would use its launch profile. Never kept in the offline copy: this stays in memory, and the
 * gateway never sends a secret back.
 */
import { describeError, errorWords } from '@/gateway/errors'
import { field } from '@/gateway/json'
import type { RPC } from '@/gateway/rpc'
import { Observable } from '@/model/observable'
import type { VaultEdit } from '@/model/vault/vaultEdit'
import { parseVaultItems, parseVaultSources, type VaultDraft, type VaultItem, type VaultSource, isRemovable } from '@/model/vault/vaultItem'
import { scrub } from '@/model/vault/vaultRedaction'

export type VaultPhase = 'loading' | 'ready' | 'failed'

/** Whether this gateway's Hermes can change a saved item (`vault.update`, Hermes 1.0). */
export type VaultEditing = 'unknown' | 'available' | 'needsUpdate'

/** Shown where Edit would be, on a Hermes without `vault.update`. */
export const editingNeedsUpdate = 'Editing needs Hermes 1.0.'

/** A password manager's own tool gets 30 s on the gateway, and a call there waits its turn. */
const unlockTimeoutMs = 45_000

export class VaultList extends Observable {
  items: VaultItem[] = []
  sources: VaultSource[] = []
  phase: VaultPhase = 'loading'
  /** Why the list didn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** The last action that didn't go through, with any secret taken out. */
  problem: string | null = null
  editing: VaultEditing = 'unknown'
  private refreshing = false

  constructor(
    /** The Hermes profile the vault belongs to. */
    readonly profile: string,
    private readonly rpc: () => RPC | null,
    private readonly unencrypted: () => boolean
  ) {
    super()
  }

  /** Password managers, without the Hermes vault itself, which is always on. */
  get managers(): VaultSource[] {
    return this.sources.filter((source) => source.needsUnlock)
  }

  /** Secrets would cross a network unencrypted, so they need your say-so each time. */
  get isUnencrypted(): boolean {
    return this.unencrypted()
  }

  /** Reloads the list. Keeps showing the old one if the reload fails. */
  async refresh() {
    if (this.refreshing) return
    const rpc = this.rpc()
    if (!rpc) {
      if (this.phase !== 'ready') this.fail(errorWords.notConnected)
      return
    }
    this.refreshing = true
    try {
      const listing = await rpc.request('vault.list', this.scope())
      const status = await rpc.request('vault.sources', this.scope())
      const items = parseVaultItems(listing)
      const sources = parseVaultSources(status)
      if (!items || !sources) throw new Error(errorWords.invalidResponse)
      this.items = items
      this.sources = sources
      this.phase = 'ready'
      this.failure = null
      this.changed()
    } catch (error) {
      if (this.phase !== 'ready') this.fail(message(error))
    } finally {
      this.refreshing = false
    }
  }

  /**
   * Saves a new item. Returns whether it was saved; if not, `problem` says why and the caller keeps
   * the form. On an unencrypted address nothing goes out without `allowingUnencrypted`.
   */
  async add(draft: VaultDraft, allowingUnencrypted = false): Promise<boolean> {
    if (!draft.isComplete || (!allowingUnencrypted && this.isUnencrypted)) return false
    this.setProblem(null)
    try {
      await this.connected().request('vault.add', this.scope(draft.params))
      await this.refresh()
      return true
    } catch (error) {
      this.setProblem(message(error, draft.secretValues))
      return false
    }
  }

  /**
   * Finds out whether Hermes has `vault.update` by calling it with no id: Hermes 1.0 refuses that
   * before it opens the vault, and an older one answers that there's no such method. Asks again on
   * a later visit until it works, so updating Hermes brings Edit.
   */
  async checkEditing() {
    const rpc = this.rpc()
    if (this.editing === 'available' || !rpc) return
    try {
      await rpc.request('vault.update', this.scope({ id: '' }))
      this.setEditing('available')
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      // Offline or timed out: still unknown, so Edit stays hidden.
      if (typeof code === 'number') this.setEditing(code === -32601 ? 'needsUpdate' : 'available')
    }
  }

  /**
   * Saves changes to an item. Returns whether they were saved; if not, `problem` says why and the
   * caller keeps the form. On an unencrypted address no secret goes out without `allowingUnencrypted`.
   */
  async update(edit: VaultEdit, allowingUnencrypted = false): Promise<boolean> {
    if (!edit.isComplete || (!allowingUnencrypted && edit.carriesSecret && this.isUnencrypted)) return false
    this.setProblem(null)
    try {
      await this.connected().request('vault.update', this.scope(edit.params))
      this.setEditing('available')
      await this.refresh()
      return true
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === -32601) {
        this.setEditing('needsUpdate')
        this.setProblem(editingNeedsUpdate)
      } else {
        this.setProblem(message(error, edit.secretValues))
      }
      return false
    }
  }

  /** Removes an item from the Hermes vault for good. */
  async remove(item: VaultItem) {
    if (!isRemovable(item)) return
    this.setProblem(null)
    try {
      const result = await this.connected().request('vault.remove', this.scope({ id: item.id }))
      this.items = this.items.filter((entry) => entry.id !== item.id)
      this.changed()
      if (field(result, 'removed') !== true) this.setProblem(`“${item.label}” was already gone.`)
    } catch (error) {
      this.setProblem(`Couldn’t remove “${item.label}”: ${message(error)}`)
    }
  }

  /**
   * Turns a password manager on or off. The switch moves at once and moves back if the gateway
   * refuses. Turning one off also locks it.
   */
  async setEnabled(enabled: boolean, source: VaultSource) {
    if (!this.sources.some((item) => item.name === source.name)) return
    this.setProblem(null)
    this.setSource(source.name, enabled)
    try {
      await this.connected().request('vault.source.set', this.scope({ name: source.name, enabled }))
      await this.refresh()
    } catch (error) {
      this.setSource(source.name, !enabled)
      this.setProblem(`Couldn’t change ${source.displayName}: ${message(error)}`)
    }
  }

  /**
   * Unlocks a password manager with its master password, which the gateway passes to the manager's
   * own tool and doesn't keep. Returns whether it worked; if not, `problem` says why. On an
   * unencrypted address nothing goes out without `allowingUnencrypted`.
   */
  async unlock(source: VaultSource, password: string, allowingUnencrypted = false): Promise<boolean> {
    if (password === '' || (!allowingUnencrypted && this.isUnencrypted)) return false
    this.setProblem(null)
    try {
      await this.connected().request('vault.unlock', this.scope({ name: source.name, password }), unlockTimeoutMs)
      await this.refresh()
      return true
    } catch (error) {
      this.setProblem(`Couldn’t unlock ${source.displayName}: ${message(error, [password])}`)
      return false
    }
  }

  /** Makes the gateway forget a password manager's session. */
  async lock(source: VaultSource) {
    this.setProblem(null)
    try {
      await this.connected().request('vault.lock', this.scope({ name: source.name }))
      await this.refresh()
    } catch (error) {
      this.setProblem(`Couldn’t lock ${source.displayName}: ${message(error)}`)
    }
  }

  /** Clears what the last action said, as a sheet closes. */
  clearProblem() {
    this.setProblem(null)
  }

  private connected(): RPC {
    const rpc = this.rpc()
    if (!rpc) throw new Error(errorWords.notConnected)
    return rpc
  }

  private scope(params: Record<string, unknown> = {}): Record<string, unknown> {
    return { ...params, profile: this.profile }
  }

  private fail(reason: string) {
    this.phase = 'failed'
    this.failure = reason
    this.changed()
  }

  private setEditing(editing: VaultEditing) {
    if (editing === this.editing) return
    this.editing = editing
    this.changed()
  }

  private setProblem(problem: string | null) {
    if (problem === this.problem) return
    this.problem = problem
    this.changed()
  }

  private setSource(name: string, enabled: boolean) {
    this.sources = this.sources.map((item) => (item.name === name ? { ...item, enabled } : item))
    this.changed()
  }
}

/** An error in words for the page, with no secret in it. */
function message(error: unknown, secrets: readonly string[] = []): string {
  if ((error as { code?: unknown } | null)?.code === -32601) return 'This gateway’s Hermes has no credential vault. Update Hermes on it.'
  return scrub(describeError(error), secrets)
}
