/** Settings › Labs: what's being tried out, for both apps. Kept on this device. */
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

export const labsWords = {
  section: 'Bot status',
  statusPlace: 'Show what a Bot is doing',
  statusPlaceNote: 'Working, typing, running in background or needing you.',
  screenSection: 'Computer and browser',
  liveScreen: 'Show a Bot’s screen in its chat',
  liveScreenNote: 'A picture of its computer or browser while it uses it, and when it needs you there. Uses more data.',
  footer: 'We’re still trying these out. They may change or go.'
} as const

const placeKey = 'labs.statusPlace'
const screenKey = 'labs.liveScreen'

export class Labs extends Observable {
  constructor() {
    super()
    // A chat in a window of its own follows too.
    for (const key of [placeKey, screenKey]) local.onChange(key, () => this.changed())
  }

  get statusPlace(): StatusPlace {
    const kept = local.get(placeKey)
    return statusPlaces.find(({ value }) => value === kept)?.value ?? usualPlace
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
}

export const labs = new Labs()

export function useLabs(): Labs {
  return useModel(labs)
}
