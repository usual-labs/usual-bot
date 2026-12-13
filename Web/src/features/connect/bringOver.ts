/**
 * The way into Bring Over, which another part of the page builds (HermesKit/BringOver). "I'm moving
 * from another bot" on the Welcome opens it once the sign-in it leads to finishes
 * (`FirstRun.requestedBringOver`). Bring Over's sheet registers itself here; until one has, the
 * request goes to Ask Hermes as a message for the main Bot, which you see before it goes.
 */
import { askHermes } from '@/features/askHermes/askHermes'

let opener: (() => void) | null = null

/** Bring Over's sheet says how to open it. Returns the way to stop. */
export function registerBringOver(open: () => void): () => void {
  opener = open
  return () => {
    if (opener === open) opener = null
  }
}

/** BringOverMessage.setUpWrittenDown's opening, for a main Bot asked without the sheet. */
const askMessage =
  'I’m moving from another bot to Hermes. Help me bring over what it knows: ask me which bot it is, then tell me in plain words what can come over and how, before you change anything.'

export function openBringOver() {
  if (opener) opener()
  else askHermes({ message: askMessage })
}
