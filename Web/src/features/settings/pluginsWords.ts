/**
 * Port of UsualUI/Settings/PluginsWords.swift: each Plugins row's status summed up across Bots, and
 * what the Plugins card asks the main Bot through Ask Hermes. Each request gives the goal and the
 * facts a Bot can't guess, and leaves the steps to it: the app hands out no commands. Ask Hermes
 * adds the line about plans, approval and keys (`askHermesCare`).
 */
import { askForRestart } from '@/model/checkup/botRestart'
import { UsualPlugin } from '@/model/plugin'
import type { DisplayStatus } from '@/model/screen/botScreen'

/** A Bot as the Plugins card asks about it: its name, and the Hermes profile it runs as. */
export interface BotProfile {
  name: string
  profile: string
}

export type BrowserSummary =
  /** No Bot has answered yet. */
  | { kind: 'checking' }
  | { kind: 'needsPlugin' }
  | { kind: 'off' }
  /** Who browses signed in as you: "Juno, CMO", or "3 of 9 Bots". */
  | { kind: 'on'; names: string }

export type ComputerSummary =
  | { kind: 'checking' }
  /** No Bot's Hermes can run a desktop. */
  | { kind: 'unsupported' }
  | { kind: 'notInstalled' }
  /** Ready for every Bot (null), or for these. */
  | { kind: 'ready'; names: string | null }
  /** In use by these Bots now. */
  | { kind: 'on'; names: string }

export const PluginSummary = {
  /** One or two Bots by name, more as a count, and `everyone` when that's all of them: "8 of 8 Bots" reads as a sum to check. */
  who(names: string[], total: number, everyone: string): string {
    if (names.length <= 2) return names.join(', ')
    return names.length === total ? everyone : `${names.length} of ${total} Bots`
  },

  /** `plugin` is whether Hermes has the plugin, null until a Bot says. */
  browser(plugin: boolean | null, on: string[], total: number): BrowserSummary {
    if (plugin === null) return { kind: 'checking' }
    if (!plugin) return { kind: 'needsPlugin' }
    return on.length === 0 ? { kind: 'off' } : { kind: 'on', names: PluginSummary.who(on, total, 'All Bots') }
  },

  /** Every Bot's `display.status`, null where it hasn't answered. */
  computer(bots: Array<{ name: string; status: Pick<DisplayStatus, 'supported' | 'installed' | 'running'> | null }>): ComputerSummary {
    const known = bots.flatMap((bot) => (bot.status ? [{ name: bot.name, status: bot.status }] : []))
    if (known.length === 0) return bots.length === 0 ? { kind: 'unsupported' } : { kind: 'checking' }
    const installed = known.filter((bot) => bot.status.supported && bot.status.installed)
    const running = installed.filter((bot) => bot.status.running)
    if (running.length > 0) {
      return {
        kind: 'on',
        names: PluginSummary.who(
          running.map((bot) => bot.name),
          bots.length,
          'all Bots'
        )
      }
    }
    if (installed.length > 0) {
      return {
        kind: 'ready',
        names:
          installed.length === bots.length
            ? null
            : PluginSummary.who(
                installed.map((bot) => bot.name),
                bots.length,
                ''
              )
      }
    }
    return known.some((bot) => bot.status.supported) ? { kind: 'notInstalled' } : { kind: 'unsupported' }
  }
}

export const pluginRepository = 'usual-labs/usual-bot'
export const pluginFolder = 'Integrations/usual-bot'
/** What installing or updating it means, before you say yes. A build that isn't a release doesn't update it by itself. */
export const installPluginWords = `Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.${UsualPlugin.ref ? ' From then on Usual Bot keeps it up to date by itself, restarting Hermes when no Bot is working.' : ''}`

/** Which plugin, for a Bot that installs it: the one this app goes with. */
export const whichPlugin = `It’s the ${pluginFolder} folder of ${pluginRepository} on GitHub${UsualPlugin.ref ? `, at commit ${UsualPlugin.ref}, which goes with this version of Usual Bot: install exactly that one` : ''}.`

const sandbox = 'If your terminal runs in a sandbox that can’t reach this Hermes, stop and tell me so.'

/** "Atlas (Hermes profile `atlas`) and Forge (Hermes profile `forge`)". */
export function botList(bots: BotProfile[]): string {
  const named = bots.map((bot) => `${bot.name} (Hermes profile \`${bot.profile}\`)`)
  const last = named.at(-1)
  if (last === undefined) return ''
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${last}` : last
}

export const PluginRequests = {
  /** After Hermes's own installer failed with `error`. */
  installPlugin(error: string | null): string {
    const parts = [
      `Install the Usual Bot plugin into every Bot on this Hermes, then check that it loaded in each one. ${whichPlugin}`
    ]
    const said = error?.trim()
    if (said) parts.push(`Hermes’s installer said: ${said}`)
    parts.push(sandbox, askForRestart)
    return parts.join('\n\n')
  },

  /** Turns browsing with my real profile on for `on` and off for `off`. */
  browser(on: BotProfile[], off: BotProfile[]): string {
    const goal: string[] = []
    if (on.length > 0) goal.push(`Set up Usual Bot’s browser view for ${botList(on)}: they should browse with my real browser profile, signed in as me, with no window.`)
    if (off.length > 0) goal.push(`Turn browsing with my real profile off for ${botList(off)}.`)
    const facts = 'Each Hermes profile has its own setting, browser.use_real_profile. The browser must run headless.'
    const work = 'Work out what this Hermes needs, do it, then check it works. Ask me first if it needs me, such as closing my browser. Tell me what you changed.'
    return [...goal, facts, work, sandbox, askForRestart].join('\n\n')
  },

  computer: [
    'Set up a Bot’s computer on this Hermes: install what Hermes needs to give my Bots a Linux desktop, then check that Hermes says it’s installed.',
    'Work out what’s needed, do it, and tell me what you changed.',
    sandbox
  ].join('\n\n')
}
