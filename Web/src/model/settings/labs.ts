/** Settings › Labs: what's being tried out, for both apps. Kept on this device. */
import { isScoringService, type ScoringService } from '@shared/scoring'
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

/** Where a Bot's chat says what the Bot is doing: a row at the end of the chat, the line under its name alone, or a capsule above the message box. */
export type StatusPlace = 'name' | 'capsule' | 'row'

export const statusPlaces: ReadonlyArray<{ value: StatusPlace; label: string }> = [
  { value: 'row', label: 'At the end of the chat' },
  { value: 'name', label: 'Under its name' },
  { value: 'capsule', label: 'Above the message box' }
]
const usualPlace: StatusPlace = 'row'

/** How many shades a long reply is drawn in, the ink of what matters included. */
export type ShadeCount = 2 | 3 | 4

export const shadeCounts: ReadonlyArray<{ value: ShadeCount; label: string }> = [
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' }
]

/** How far from the ink the shades go. */
export type ShadeFade = 'gentle' | 'medium' | 'strong'

export const shadeFades: ReadonlyArray<{ value: ShadeFade; label: string }> = [
  { value: 'gentle', label: 'Gentle' },
  { value: 'medium', label: 'Medium' },
  { value: 'strong', label: 'Strong' }
]

export const labsWords = {
  section: 'Bot status',
  statusPlace: 'Show what a Bot is doing',
  statusPlaceNote: 'Working, typing, running in background or needing you.',
  screenSection: 'Computer and browser',
  liveScreen: 'Show a Bot’s screen in its chat',
  liveScreenNote: 'A picture of its computer or browser while it uses it, and when it needs you there. Uses more data.',
  shades: 'Reply shading',
  shadeReplies: 'Shade long replies',
  shadeRepliesNote: 'What matters stands out and the rest fades. Point at a faded line to read it.',
  shadeCount: 'Shades',
  shadeCountNote: 'How many, from what matters most to what matters least.',
  shadeFade: 'Fade',
  shadeFadeNote: 'How far the lines that matter less fade.',
  footer: 'We’re still trying these out. They may change or go.'
} as const

const placeKey = 'labs.statusPlace'
const screenKey = 'labs.liveScreen'
const shadesKey = 'labs.shades'
const servicesKey = 'labs.shades.service'
const countKey = 'labs.shades.count'
const fadeKey = 'labs.shades.fade'

export class Labs extends Observable {
  constructor() {
    super()
    // A chat in a window of its own follows too.
    for (const key of [placeKey, screenKey, shadesKey, servicesKey, countKey, fadeKey]) local.onChange(key, () => this.changed())
  }

  get statusPlace(): StatusPlace {
    const kept = local.get(placeKey)
    return statusPlaces.find(({ value }) => value === kept)?.value ?? usualPlace
  }

  /** A Bot's status has a line under its name. Otherwise a chat's header is one line, the name alone. */
  get hasNameLine(): boolean {
    return this.statusPlace === 'name'
  }

  setStatusPlace(place: StatusPlace) {
    if (this.statusPlace === place) return
    local.set(placeKey, place === usualPlace ? null : place)
    this.changed()
  }

  /** The Bot's screen shows at the end of its chat (`liveScreen.ts`). */
  get liveScreen(): boolean {
    return local.get(screenKey) === 'on'
  }

  setLiveScreen(on: boolean) {
    if (this.liveScreen === on) return
    local.set(screenKey, on ? 'on' : null)
    this.changed()
  }

  /** The service that scores long replies, whose sentences are then shaded by how much they matter; `null` while that's off. The Mac only, for now. */
  get shades(): ScoringService | null {
    return local.get(shadesKey) === '1' ? this.shadesService : null
  }

  get shadesService(): ScoringService {
    const kept = local.get(servicesKey)
    return isScoringService(kept) ? kept : 'vercel'
  }

  setShades(on: boolean) {
    if ((this.shades !== null) === on) return
    local.set(shadesKey, on ? '1' : null)
    this.changed()
  }

  setShadesService(service: ScoringService) {
    if (this.shadesService === service) return
    local.set(servicesKey, service)
    this.changed()
  }

  get shadeCount(): ShadeCount {
    const kept = local.get(countKey)
    return shadeCounts.find(({ value }) => String(value) === kept)?.value ?? 3
  }

  setShadeCount(count: ShadeCount) {
    if (this.shadeCount === count) return
    local.set(countKey, count === 3 ? null : String(count))
    this.changed()
  }

  get shadeFade(): ShadeFade {
    const kept = local.get(fadeKey)
    return shadeFades.find(({ value }) => value === kept)?.value ?? 'medium'
  }

  setShadeFade(fade: ShadeFade) {
    if (this.shadeFade === fade) return
    local.set(fadeKey, fade === 'medium' ? null : fade)
    this.changed()
  }
}

export const labs = new Labs()

export function useLabs(): Labs {
  return useModel(labs)
}
