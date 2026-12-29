/**
 * What a request about the plugin names: which plugin, and which Bots. A request gives the goal and the facts a
 * Bot can't guess, and leaves the steps to it: the app hands out no commands.
 */
import { UsualPlugin } from '@/model/plugin'

/** A Bot as a request names it: its name, and the Hermes profile it runs as. */
export interface BotProfile {
  name: string
  profile: string
}

export const pluginRepository = 'usual-labs/usual-bot'
export const pluginFolder = 'Integrations/usual-bot'
/** Which plugin, for a Bot that installs it: the one this app goes with. Naming the commit pins it, which `keepPlugin.ts` takes as a yes to later updates, so it says that too. */
export const whichPlugin = `It’s the ${pluginFolder} folder of ${pluginRepository} on GitHub${UsualPlugin.ref ? `, at commit ${UsualPlugin.ref}, which goes with this version of Usual Bot: install exactly that one. From then on Usual Bot keeps it up to date by itself, and restarts Hermes when no Bot is working` : ''}.`

/** "Atlas (Hermes profile `atlas`) and Forge (Hermes profile `forge`)". */
export function botList(bots: BotProfile[]): string {
  const named = bots.map((bot) => `${bot.name} (Hermes profile \`${bot.profile}\`)`)
  const last = named.at(-1)
  if (last === undefined) return ''
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${last}` : last
}
