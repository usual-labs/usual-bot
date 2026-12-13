/**
 * Port of HermesKit/Chat/AlwaysAllowList.swift and HermesKit/Stores/AppModel+Allowed.swift.
 *
 * One Bot's Always-allow rules: `command_allowlist` in its profile's `config.yaml`, where Hermes saves
 * an “Always allow” answer. Read and changed through the gateway's `/api/config` route, the one the
 * official app's settings use. Removing a rule takes it out of the file, and Hermes stops honouring it
 * on its next check (`_sync_permanent_from_disk`); nothing here ever adds one.
 */
import { describeError } from '@/gateway/errors'
import { field } from '@/gateway/json'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { type HTTPSource, profilePath } from '@/model/profile/http'
import type { ListPhase } from '@/model/skills/SkillList'

/** A rule as Hermes keeps it: command text, a shell-style glob (`podman *`) or one of Hermes's rule names (`recursive delete`). */
export type AllowRule = string

export function isGlob(rule: AllowRule): boolean {
  return /[*?[]/.test(rule)
}

/** What a rule lets the Bot run without asking. */
export function ruleCovers(rule: AllowRule): string {
  return isGlob(rule) ? 'Any command that matches this runs without asking.' : 'This command, or anything Hermes flags by this name, runs without asking.'
}

/**
 * The rules in a profile's config. `null` when the list is one string, which Hermes parses as YAML and
 * still honours; anything else that isn't a list of strings Hermes ignores, so it reads as none.
 */
export function allowPatterns(config: unknown): AllowRule[] | null {
  const list = field(config, 'command_allowlist')
  if (typeof list === 'string') return null
  if (!Array.isArray(list)) return []
  const patterns = list.filter((entry): entry is string => typeof entry === 'string')
  return patterns.length === list.length ? patterns : []
}

/** `current` without `pattern`, or `null` when it isn't there. Never anything `current` lacks: a removal can only narrow what the Bot may do. */
export function withoutRule(pattern: AllowRule, current: readonly AllowRule[]): AllowRule[] | null {
  return current.includes(pattern) ? current.filter((rule) => rule !== pattern) : null
}

export class AlwaysAllowList extends Observable {
  rules: AllowRule[] = []
  phase: ListPhase = 'loading'
  /** Why the list didn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** The last removal that didn't go through, in words. */
  problem: string | null = null
  /** The list is one string, as an older Hermes `config set` saved it. Hermes still honours it; this page can't read it, so it shows none and changes nothing. */
  isOldFormat = false
  /** The demo keeps its rules in memory. */
  isDemo = false
  private refreshing = false

  constructor(
    readonly profile: string,
    private readonly http: HTTPSource
  ) {
    super()
  }

  /** Reloads the rules. Keeps showing the old ones if the reload fails. */
  async refresh() {
    const http = this.http()
    if (this.isDemo || this.refreshing || !http) return
    this.refreshing = true
    try {
      const patterns = allowPatterns(await http<unknown>(profilePath('/api/config', this.profile, '&include_defaults=false')))
      const loaded = patterns ?? []
      if (loaded.join('\n') !== this.rules.join('\n')) this.rules = loaded
      this.isOldFormat = patterns === null
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /**
   * Takes one rule out, so the Bot asks again before running what it covered. The list is read again
   * first and sent back with only this rule gone, so it narrows what that read held. Hermes takes only
   * the whole list, so a change made elsewhere between the read and the write is lost. Returns whether it went.
   */
  async remove(rule: AllowRule): Promise<boolean> {
    this.problem = null
    if (this.isDemo) {
      this.rules = this.rules.filter((item) => item !== rule)
      this.changed()
      return true
    }
    const http = this.http()
    if (!http) return false
    try {
      const current = allowPatterns(await http<unknown>(profilePath('/api/config', this.profile, '&include_defaults=false')))
      if (current === null) {
        this.isOldFormat = true
        this.rules = []
        this.problem = 'These rules are saved in an older form. Change them in config.yaml.'
        return false
      }
      const remaining = withoutRule(rule, current)
      // Already gone, by hand or from another app.
      if (remaining === null) {
        this.rules = current
        return true
      }
      await http<unknown>(profilePath('/api/config', this.profile), { method: 'PUT', body: { config: { command_allowlist: remaining }, profile: this.profile } })
      this.rules = remaining
      return true
    } catch (error) {
      this.problem = `Couldn’t remove “${rule}”: ${describeError(error)}`
      return false
    } finally {
      this.changed()
    }
  }

  /** The demo's rules, kept in memory. */
  showDemo(rules: AllowRule[]) {
    this.isDemo = true
    this.rules = rules
    this.phase = 'ready'
    this.changed()
  }
}

/** Each Bot's list on one gateway, made once and kept while it's in use. */
class GatewayAllowLists {
  private lists = new Map<string, AlwaysAllowList>()
  /** The demo's rules by Bot ID (`demo/chatCards.ts`). */
  demoRules: Map<string, AllowRule[]> | null = null

  constructor(private readonly model: GatewayModel) {
    model.events.on('agentMoved', ({ from }) => this.lists.delete(from))
    model.events.on('agentForgotten', (id) => this.lists.delete(id))
  }

  list(contact: Contact): AlwaysAllowList {
    let list = this.lists.get(contact.id)
    if (!list) {
      list = new AlwaysAllowList(profileOf(contact), () => (this.model.onlineLink ? this.model.http : null))
      if (this.model.isDemo) list.showDemo(this.demoRules?.get(contact.id) ?? [])
      this.lists.set(contact.id, list)
    }
    return list
  }
}

const allowLists = new WeakMap<GatewayModel, GatewayAllowLists>()

/** The Always-allow rules of `contact`'s profile on `model`. Call `refresh()` to load them. */
export function gatewayAllowLists(model: GatewayModel): GatewayAllowLists {
  let found = allowLists.get(model)
  if (!found) {
    found = new GatewayAllowLists(model)
    allowLists.set(model, found)
  }
  return found
}
