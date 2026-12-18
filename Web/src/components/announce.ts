/**
 * Port of `AccessibilityNotification.Announcement`: says something to screen readers without
 * moving focus, such as "Marked as unread". One polite live region for the page.
 */
let region: HTMLElement | null = null

export function announce(text: string) {
  if (typeof document === 'undefined' || !text) return
  if (!region || !region.isConnected) {
    region = document.createElement('div')
    region.setAttribute('aria-live', 'polite')
    region.setAttribute('role', 'status')
    region.className = 'sr-only'
    document.body.append(region)
  }
  const target = region
  // Cleared first, so saying the same words twice is heard twice.
  target.textContent = ''
  setTimeout(() => {
    target.textContent = text
  }, 50)
}
