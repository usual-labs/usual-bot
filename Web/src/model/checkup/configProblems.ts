/**
 * Port of HermesKit/Gateway/ConfigProblems.swift: the parts of each Bot's `config.yaml` Hermes
 * ignores, as it warns at launch (Hermes 1.0's `GET /api/config/issues`), for Settings › Gateway,
 * the main Bot's first. Hidden when Hermes has no such route.
 */
import type { GatewayHTTP } from '@/gateway/http'
import { Observable } from '@/model/observable'

export interface ConfigIssue {
  /** `error` or `warning`. */
  severity: string
  message: string
  /** What to change, in Hermes's words. May be empty. */
  hint: string
}

/** One Bot's config problems. */
export interface BotConfigIssues {
  /** The Hermes profile, `default` for the main Bot. */
  profile: string
  issues: ConfigIssue[]
}

/** The route's answer, `{issues: [...]}`. Throws on anything else: a Hermes without the route may answer with its page. */
export function parseConfigIssues(body: unknown): ConfigIssue[] {
  const issues = (body as { issues?: unknown } | null)?.issues
  if (!Array.isArray(issues)) throw new Error('Not a list of config issues.')
  return issues.flatMap((issue: Record<string, unknown>) =>
    typeof issue?.message === 'string'
      ? [{ severity: typeof issue.severity === 'string' ? issue.severity : 'warning', message: issue.message, hint: typeof issue.hint === 'string' ? issue.hint : '' }]
      : []
  )
}

export const configIssuesPath = (profile: string) => `/api/config/issues?profile=${encodeURIComponent(profile)}`

/** What Ask Hermes to Fix opens with: the problem as Hermes put it, and whose it is. The user reads it, and can change it, before it goes. */
export function configFixRequest(issue: ConfigIssue, bot: string, profile: string): string {
  const parts = [`Hermes ignores part of ${bot}'s config.yaml (Hermes profile \`${profile}\`). It says: ${issue.message}`]
  if (issue.hint.trim()) parts.push(`Its hint: ${issue.hint.trim()}`)
  parts.push('Fix it, then check that Hermes no longer reports it. Tell me what you changed. If it needs a restart, do it last: this chat drops for a moment.')
  return parts.join('\n\n')
}

export class ConfigProblems extends Observable {
  /** Only Bots with problems. */
  bots: BotConfigIssues[] = []
  isDemo = false

  constructor(private readonly http: () => GatewayHTTP | null) {
    super()
  }

  get count(): number {
    return this.bots.reduce((total, bot) => total + bot.issues.length, 0)
  }

  /** Reads every Bot's. A Hermes without the route fails the first (404, or a page that isn't JSON), and nothing shows; a Bot that fails after that is left out. */
  async refresh(profiles: string[]) {
    if (this.isDemo) return
    const http = this.http()
    if (!http) return
    const found: BotConfigIssues[] = []
    for (const [index, profile] of profiles.entries()) {
      try {
        const issues = parseConfigIssues(await http<unknown>(configIssuesPath(profile)))
        if (issues.length) found.push({ profile, issues })
      } catch {
        if (index === 0) break
      }
    }
    if (this.http() !== http) return
    this.bots = found
    this.changed()
  }

  /** One problem in the demo's Ops. Nothing is contacted. */
  showDemo() {
    this.isDemo = true
    this.bots = [{ profile: 'ops', issues: [{ severity: 'warning', message: "custom_providers[0] 'homelab' has no base_url", hint: 'Add base_url, or remove the entry.' }] }]
    this.changed()
  }
}
