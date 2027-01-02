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

/** How the app says something in passing. The Mac only: iPhone has no popups of its own. */
export type PopupLook = 'card' | 'pill'

export const popupLooks: ReadonlyArray<{ value: PopupLook; label: string }> = [
  { value: 'card', label: 'Card on the right' },
  { value: 'pill', label: 'Pill at the top' }
]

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
  section: 'Experiments',
  /** Over them, in place of the section's name. */
  heading: 'Experiments. They may change or go.',
  statusPlace: 'Bot status',
  replyBubbles: 'Reply bubbles',
  clearBox: 'Nothing above the message box',
  clearBoxNote: 'Goals, queues and notices go in the chat and the chat list.',
  popupLook: 'Popups',
  routineCalendar: 'Routines calendar',
  liveScreen: 'Bot’s screen in its chat',
  liveScreenNote: 'Uses more data.',
  xPosts: 'Posts from X',
  artifactWakes: 'Wake a Bot after you change its artifact',
  artifactWakesNote: 'Adds a switch to each artifact’s menu. With it on, the Bot hears about your changes five minutes after the last one, and each time costs a turn.',
  /** `device`: "Mac" or "iPhone". */
  xPostsNote: (device: string) => `X sees this ${device}’s address.`,
  tinyDictation: 'Dictate with TinyASR',
  /** What it is and what turning it on does. */
  tinyDictationNote: (megabytes: number) => `Telegram’s, on this iPhone. Downloads ${megabytes} MB from Hugging Face.`,
  shadeReplies: 'Shade long replies',
  /** Where they go, said before it's turned on. */
  shadeRepliesNote: (service: string) => `Sends them and your messages to ${service}.`,
  shadeCount: 'Shades',
  shadeFade: 'Fade'
} as const

const placeKey = 'labs.statusPlace'
const bubblesKey = 'labs.replyBubbles'
const clearBoxKey = 'labs.clearBox'
const popupKey = 'labs.popupLook'
const calendarKey = 'labs.routineCalendar'
const screenKey = 'labs.liveScreen'
const tinyKey = 'labs.tinyDictation'
const wakesKey = 'labs.artifactWakes'
const shadesKey = 'labs.shades'
const servicesKey = 'labs.shades.service'
const countKey = 'labs.shades.count'
const fadeKey = 'labs.shades.fade'

export class Labs extends Observable {
  constructor() {
    super()
    // A chat in a window of its own follows too.
    for (const key of [placeKey, bubblesKey, clearBoxKey, popupKey, calendarKey, screenKey, wakesKey, tinyKey, shadesKey, servicesKey, countKey, fadeKey]) local.onChange(key, () => this.changed())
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

  /** A Bot's messages are in bubbles, as yours are. On unless it's turned off. */
  get replyBubbles(): boolean {
    return local.get(bubblesKey) !== 'off'
  }

  setReplyBubbles(on: boolean) {
    if (this.replyBubbles === on) return
    local.set(bubblesKey, on ? null : 'off')
    this.changed()
  }

  /** What sits in bars above the message box goes elsewhere: the end of the chat, its header, and the chat list (`chatPlaces.ts`). */
  get clearBox(): boolean {
    return local.get(clearBoxKey) === 'on'
  }

  setClearBox(on: boolean) {
    if (this.clearBox === on) return
    local.set(clearBoxKey, on ? 'on' : null)
    this.changed()
  }

  get popupLook(): PopupLook {
    return local.get(popupKey) === 'pill' ? 'pill' : 'card'
  }

  setPopupLook(look: PopupLook) {
    if (this.popupLook === look) return
    local.set(popupKey, look === 'card' ? null : look)
    this.changed()
  }

  /** The Routines page is a calendar, with results open beside its Inbox. The Mac only: iPhone has no such page. */
  get routineCalendar(): boolean {
    return local.get(calendarKey) === 'on'
  }

  setRoutineCalendar(on: boolean) {
    if (this.routineCalendar === on) return
    local.set(calendarKey, on ? 'on' : null)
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

  /** Dictation is TinyASR's (`Mobile/src/phone/tinyEars.ts`), whatever Settings › Voice says. iPhone only, for now. */
  get tinyDictation(): boolean {
    return local.get(tinyKey) === 'on'
  }

  setTinyDictation(on: boolean) {
    if (this.tinyDictation === on) return
    local.set(tinyKey, on ? 'on' : null)
    this.changed()
  }

  /** Each artifact's menu offers to tell its Bot about your changes. Which ones do is kept on the gateway. */
  get artifactWakes(): boolean {
    return local.get(wakesKey) === 'on'
  }

  setArtifactWakes(on: boolean) {
    if (this.artifactWakes === on) return
    local.set(wakesKey, on ? 'on' : null)
    this.changed()
  }

  /** The service that scores long replies, whose sentences are then shaded by how much they matter; `null` while that's off. */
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

  /** The Mac only: iPhone's Markdown view has one grey (`Mobile/src/chat/shade.ts`). */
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
