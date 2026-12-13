/**
 * Port of HermesKit/Roster/BotProfiles.swift.
 *
 * Making and removing Bots on the gateway: a Bot is a Hermes profile. `profiles.create` and
 * `profiles.set_asset` are on the socket (`tui_gateway/methods_profiles.py`); deleting is only
 * `DELETE /api/profiles/{name}` (`hermes_cli/web_routers/profiles.py`).
 */
import type { GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'
import { BotMetaWrite } from '@/model/roster/botMetaWrite'
import type { BotName } from '@/model/roster/botName'
import { escapePart } from '@/model/profile/http'

export const BotProfiles = {
  /**
   * Creates the profile the way the official app's New Bot does with nothing changed under Advanced,
   * except that it starts fresh rather than as a copy of `default`: Hermes's bundled skills, the
   * gateway's own model and provider keys (`mirror_credentials`, on by default) and its sign-ins
   * shared rather than copied (`share_auth`), and a short SOUL.md that tells the Bot its name.
   * Returns the profile name.
   */
  async create(rpc: RPC, name: BotName, description: string | null): Promise<string> {
    const params: Record<string, unknown> = { name: name.profile, share_auth: true, soul: soul(name, description) }
    if (description) params.description = description
    const result = await rpc.request<{ name?: unknown }>('profiles.create', params)
    return typeof result?.name === 'string' ? result.name : name.profile
  },

  /** Whether the new profile has a model it can reply with. `null` when the gateway can't say. */
  async canReply(rpc: RPC, profile: string): Promise<boolean | null> {
    const result = await rpc.request<{ ok?: unknown }>('setup.runtime_check', { profile }).catch(() => null)
    return typeof result?.ok === 'boolean' ? result.ok : null
  },

  /**
   * Stores `dataURL` (a PNG data URL from `preparePicture`) as the Bot's picture, then marks it a
   * photo, which gives the Bot a new revision so every app reads the picture again.
   */
  async setPicture(rpc: RPC, profile: string, dataURL: string) {
    await BotProfiles.storePicture(rpc, profile, dataURL)
    await BotMetaWrite.setPictureKind(rpc, profile, true)
  },

  /** Stores the picture alone; apps read it again only once it's marked a photo (`setPictureKind`). */
  async storePicture(rpc: RPC, profile: string, dataURL: string) {
    await rpc.request('profiles.set_asset', { name: profile, asset: 'avatar', data: dataURL })
  },

  /** Removes the Bot's picture, so apps draw its face again. */
  async removePicture(rpc: RPC, profile: string) {
    await rpc.request('profiles.set_asset', { name: profile, asset: 'avatar', clear: true })
    await BotMetaWrite.setPictureKind(rpc, profile, false)
  },

  /**
   * Deletes the profile and everything in its folder. Hermes stops the Bot's gateway first, which can
   * take ten seconds, then removes the folder. "Settlement pending" still answers ok: the folder is
   * gone either way.
   */
  async delete(http: GatewayHTTP, profile: string) {
    await http(`/api/profiles/${escapePart(profile)}`, { method: 'DELETE' })
  }
}

/** The official app's starting SOUL.md (`composeSoul` with no SOUL of its own), less the messaging section the gateway now adds by itself (`bot_mode_protocol`). */
export function soul(name: BotName, description: string | null): string {
  const lines = [`# ${name.title}`, '']
  if (description) lines.push(`**Mission:** ${description}`, '')
  lines.push(
    `You are ${name.title}, a persistent named agent (profile \`${name.profile}\`) on this machine.`,
    'You keep your own memory, skills, and conversation history across sessions.'
  )
  return lines.join('\n')
}
