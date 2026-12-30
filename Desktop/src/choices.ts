import type { DesktopChoices } from '../../Web/shared/desktopMac.js'
import { watch } from '../../Web/src/model/watch/watch.js'
import type { PageIPC } from './fromPage.js'
import type { DesktopSettings } from './settings.js'

export function choicesOf(settings: DesktopSettings): DesktopChoices {
  return { spellCheck: settings.spellCheck !== false, menuBar: settings.menuBar !== false, autoUpdate: settings.autoUpdate !== false, betas: settings.betas === true }
}

/** Only the known switches, and only as `true` or `false`. */
export function choiceChange(raw: unknown): Partial<DesktopChoices> {
  if (!raw || typeof raw !== 'object') return {}
  const change: Partial<DesktopChoices> = {}
  for (const key of ['spellCheck', 'menuBar', 'autoUpdate', 'betas'] as const) {
    const value = (raw as Record<string, unknown>)[key]
    if (typeof value === 'boolean') change[key] = value
  }
  return change
}

/** Settings › General's Mac switches: kept in the app's own settings, and done at once. */
export function startChoices(ipc: PageIPC, settings: { get(): DesktopSettings; set(change: Partial<DesktopSettings>): void }, apply: (choices: DesktopChoices) => void) {
  apply(choicesOf(settings.get()))
  ipc.handle<DesktopChoices>('desktop:choices', choicesOf({}), () => choicesOf(settings.get()))
  ipc.handle<DesktopChoices>('desktop:choose', choicesOf({}), (raw) => {
    const change = choiceChange(raw)
    settings.set(change)
    const choices = choicesOf(settings.get())
    for (const [key, on] of Object.entries(change)) watch('choice.set', { choice: key, on })
    apply(choices)
    return choices
  })
}
