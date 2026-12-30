/** Settings › Labs: what's being tried out, for both apps. Kept on this device. */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

/** Where a Bot's chat says what the Bot is doing: the line under its name, a capsule above the message box, or a row at the end of the chat. */
export type StatusPlace = 'name' | 'capsule' | 'row'

export const statusPlaces: ReadonlyArray<{ value: StatusPlace; label: string }> = [
  { value: 'name', label: 'Under its name' },
  { value: 'capsule', label: 'Above the message box' },
  { value: 'row', label: 'At the end of the chat' }
]

export const labsWords = {
  section: 'Bot status',
  statusPlace: 'Show what a Bot is doing',
  statusPlaceNote: 'Working, typing, running in background or needing you.',
  footer: 'We’re still trying these out. They may change or go.'
} as const

const placeKey = 'labs.statusPlace'

export class Labs extends Observable {
  constructor() {
    super()
    // A chat in a window of its own follows too.
    local.onChange(placeKey, () => this.changed())
  }

  get statusPlace(): StatusPlace {
    const kept = local.get(placeKey)
    return statusPlaces.find(({ value }) => value === kept)?.value ?? 'name'
  }

  setStatusPlace(place: StatusPlace) {
    if (this.statusPlace === place) return
    local.set(placeKey, place === 'name' ? null : place)
    this.changed()
  }
}

export const labs = new Labs()

export function useLabs(): Labs {
  return useModel(labs)
}
