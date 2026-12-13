/**
 * Port of HermesKit/Roster/BotMetaWrite.swift.
 *
 * Saves a Bot's own settings on the gateway, in `ui_meta['hermes-bots']`: its sidebar section, its
 * name, what kind of picture it has and whether it's pinned or hidden.
 */
import type { RPC } from '@/gateway/rpc'

const key = 'hermes-bots'
const attempts = 3

/** Where a Bot is filed, as saved on it. Both absent means no section. */
export interface ContactPlacement {
  id?: string
  name?: string
}

type Meta = Record<string, unknown>

export const BotMetaWrite = {
  setSection(rpc: RPC, profile: string, placement: ContactPlacement) {
    return update(rpc, profile, (meta) => {
      meta.sectionId = placement.id ?? null
      meta.sectionName = placement.name ?? null
    })
  },

  /** The Bot's name, as the official app's Edit Profile saves it. An empty name goes back to the one Hermes gives the profile. */
  setTitle(rpc: RPC, profile: string, title: string) {
    return update(rpc, profile, (meta) => {
      meta.title = title
    })
  },

  /**
   * Marks the picture as one the user chose (`photo`) or none (`shape`, the drawn face), as the
   * official app does beside `profiles.set_asset`. The write also gives the Bot a new revision,
   * which is how every app learns to read its picture again.
   */
  setPictureKind(rpc: RPC, profile: string, isPhoto: boolean) {
    return update(rpc, profile, (meta) => {
      meta.imageKind = isPhoto ? 'photo' : 'shape'
    })
  },

  /** A new Bot's name and, once its picture is stored, its picture kind, in one write. */
  setNewBot(rpc: RPC, profile: string, title: string, isPhoto: boolean) {
    return update(rpc, profile, (meta) => {
      meta.title = title
      if (isPhoto) meta.imageKind = 'photo'
    })
  },

  /** Hides the Bot from the sidebar, or shows it again; the official app writes `false` to show. */
  setHidden(rpc: RPC, profile: string, isHidden: boolean) {
    return update(rpc, profile, (meta) => {
      meta.hidden = isHidden
    })
  },

  /** Pins the Bot to the top of the sidebar, here and in the official app, or unpins it. */
  setPinned(rpc: RPC, profile: string, isPinned: boolean) {
    return update(rpc, profile, (meta) => {
      meta.pinned = isPinned
    })
  }
}

/**
 * `profiles.configure` replaces the whole `hermes-bots` value, and the official app keeps more in it
 * than Usual Bot reads. So this reads the stored value raw, applies `change`, and sends it back
 * guarded by its revision, trying again if something else wrote in between.
 */
async function update(rpc: RPC, profile: string, change: (meta: Meta) => void): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const list = await rpc.request<{ profiles?: unknown }>('profiles.list', { include_sessions: false })
    const rows = Array.isArray(list?.profiles) ? (list.profiles as Meta[]) : null
    const row = rows?.find((item) => item?.name === profile)
    if (!row) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')

    const stored = (row.ui_meta as Meta | undefined)?.[key]
    const meta: Meta = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...(stored as Meta) } : {}
    // The official app leaves this out of every write too.
    delete meta.chat
    change(meta)

    const params: Meta = { name: profile, ui_meta: { [key]: meta } }
    // An older gateway reports no revisions, and takes the write unguarded.
    const revisions = row.ui_meta_revisions
    if (revisions && typeof revisions === 'object' && !Array.isArray(revisions)) {
      const revision = (revisions as Record<string, unknown>)[key]
      params.ui_meta_expected_revisions = { [key]: Math.max(typeof revision === 'number' ? revision : 0, 0) }
    }

    const result = await rpc.request<{ applied?: Meta }>('profiles.configure', params)
    if (result?.applied?.ui_meta_conflicts !== undefined && result.applied.ui_meta_conflicts !== null) continue
    if (result?.applied?.ui_meta !== true) throw new Error('The gateway didn’t save it. Update Hermes and try again.')
    return
  }
  throw new Error('This Bot was changing somewhere else at the same time. Try again.')
}
