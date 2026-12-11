/**
 * Port of HermesKit/Vault/VaultRedaction.swift: keeps secrets out of what the page shows. The
 * gateway scrubs its vault errors, but a password manager's own error text passes through it, so
 * the page scrubs again before showing any of it.
 */
const hidden = '[hidden]'

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `text` without `secrets`, `password=…`-style pairs, or anything shaped like a card number. */
export function scrub(text: string, secrets: readonly string[] = []): string {
  let scrubbed = text
  // Longest first: a shorter secret inside a longer one mustn't leave the rest behind.
  for (const secret of secrets.filter((item) => item !== '').sort((a, b) => b.length - a.length)) {
    scrubbed = scrubbed.replace(new RegExp(escaped(secret), 'giu'), hidden)
  }
  scrubbed = scrubbed.replace(/((?:password|passwd|secret|token|otp|cvc|code)["']?\s*[:=]\s*)\S+/giu, `$1${hidden}`)
  return scrubbed.replace(/\b\d(?:[ -]?\d){11,18}\b/gu, hidden)
}
