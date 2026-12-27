/** Trial 12's switches: opening at login, and which of Apple's extensions this build has. */
import { useEffect, useState } from 'react'
import { SettingsToggle } from '@/features/settings/parts'
import type { DesktopExtras, DesktopTrials } from '@shared/desktopTrials'

export function extensionWords(extras: DesktopExtras): string {
  if (!extras.packaged) return 'The Share menu, the widget and Shortcuts work only in a packaged app.'
  if (extras.extensions.length === 0) return 'This build has no extensions in it.'
  if (!extras.shared) return 'The extensions are in this build, but it isn’t signed with a certificate, so macOS won’t let them share with the app.'
  return `${extras.extensions.length} extensions are in this build and share a folder with the app.`
}

export function ExtrasParts({ bridge }: { bridge: DesktopTrials }) {
  const [extras, setExtras] = useState<DesktopExtras | null>(null)
  useEffect(() => {
    const look = () => void bridge.extras().then(setExtras)
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [bridge])
  if (!extras) return null
  return (
    <div className="rounded-lg border border-border">
      <SettingsToggle
        label="Open at login"
        checked={extras.opensAtLogin}
        disabled={!extras.packaged}
        onChange={(on) => void bridge.setOpensAtLogin(on).then(setExtras)}
        note={extras.packaged ? (extras.loginNeedsApproval ? 'macOS wants your OK first: System Settings › General › Login Items.' : undefined) : 'Only for a packaged app.'}
      />
      <p className="px-3.5 pb-3 text-secondary-ink">{extensionWords(extras)}</p>
    </div>
  )
}
