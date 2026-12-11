/**
 * Port of UsualUI's `SignInPage` (Profile/ConnectorsSection.swift) for the browser: a provider's
 * sign-in page in a tab of its own. The gateway answers with the page's address only after a
 * round trip, by when a browser no longer counts the click and blocks the new tab; so the tab opens
 * blank on the click and goes to the page once it's known, or closes when there's none.
 */
export function openSignInPage(): (url: string | null) => void {
  const tab = typeof window === 'undefined' ? null : window.open('', '_blank')
  if (tab) tab.opener = null
  let done = false
  return (url) => {
    if (done) return
    done = true
    if (!tab) {
      // The browser blocked the blank tab: try once more with the address itself.
      if (url) window.open(url, '_blank', 'noopener')
      return
    }
    if (url) tab.location.href = url
    else tab.close()
  }
}
