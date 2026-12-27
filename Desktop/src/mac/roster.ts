import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopPictures, DesktopRoster } from '../../../Web/shared/desktopTrials.js'
import { writeWhole } from './asks.js'

const most = 500
const words = (value: unknown, length: number) => (typeof value === 'string' ? value.slice(0, length) : '')

/** The page's word on who there is, checked, as it's written where the extensions read it (Desktop/extensions/Shared/Roster.swift). */
export function rosterFrom(raw: unknown): DesktopRoster {
  const { signedIn, gateway, gatewayName, chats, often } = (raw ?? {}) as Partial<DesktopRoster>
  const listed = (Array.isArray(chats) ? chats : []).slice(0, most).flatMap((chat: Partial<DesktopRoster['chats'][number]> | null) => {
    const { id, name, isRoom, tint } = chat ?? {}
    return typeof id === 'string' && id !== '' && typeof name === 'string' ? [{ id, name: name.slice(0, 100), isRoom: isRoom === true, tint: /^#[0-9a-f]{6}$/i.test(tint ?? '') ? tint! : '#808080' }] : []
  })
  return {
    signedIn: signedIn === true,
    gateway: words(gateway, 200),
    gatewayName: words(gatewayName, 100) || null,
    chats: listed,
    often: (Array.isArray(often) ? often : []).filter((id) => typeof id === 'string').slice(0, most)
  }
}

export function writeRoster(folder: string, roster: DesktopRoster) {
  mkdirSync(folder, { recursive: true })
  writeWhole(join(folder, 'roster.json'), JSON.stringify(roster))
}

/** A Bot's picture's file: its ID, with anything but letters and digits written as `_` and its code. */
export const pictureName = (id: string, look: 'light' | 'dark') => `${[...new TextEncoder().encode(id)].map((byte) => (/[0-9A-Za-z]/.test(String.fromCharCode(byte)) ? String.fromCharCode(byte) : `_${byte.toString(16).padStart(2, '0')}`)).join('')}-${look}.png`

function pngOf(picture: unknown): Buffer | null {
  const data = typeof picture === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(picture)?.[1] : undefined
  return data && data.length < 2_000_000 ? Buffer.from(data, 'base64') : null
}

/** Writes each Bot's picture, and takes away those of Bots that are gone. */
export function writePictures(folder: string, raw: unknown): number {
  const place = join(folder, 'Pictures')
  mkdirSync(place, { recursive: true })
  const kept = new Set<string>()
  for (const [id, looks] of Object.entries((raw ?? {}) as Partial<DesktopPictures>).slice(0, most)) {
    for (const look of ['light', 'dark'] as const) {
      const png = pngOf(looks?.[look])
      if (!png) continue
      const name = pictureName(id, look)
      kept.add(name)
      writeWhole(join(place, name), png)
    }
  }
  for (const name of readdirSync(place)) if (!kept.has(name)) rmSync(join(place, name), { force: true })
  return kept.size
}
