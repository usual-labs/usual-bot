/**
 * What the plugin tells a Bot when you changed its artifact and turned Wake on for it
 * (`Integrations/usual-bot/artifact_wakes.py`). It starts a turn in the Bot's chat, and nobody but the Bot
 * reads it: what the Bot then does or says is what the chat shows.
 */
const opening = '<usual-bot-artifact-changes'
const closing = '</usual-bot-artifact-changes>'

/** The whole message, so words of yours that only mention it stay. */
export function isArtifactWake(text: string): boolean {
  return text.startsWith(opening) && text.endsWith(closing)
}

/** The same in the chat list's preview, which the gateway cuts short. */
export function isArtifactWakePreview(text: string): boolean {
  return text.startsWith(opening)
}
