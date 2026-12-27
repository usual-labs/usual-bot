/** Port of the Mac's Open Hermes for More Settings (MachineView.swift, GatewaySettings.swift): only in the desktop app, where the official Hermes app is installed. */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { desktop } from '@/lib/desktop'

/** Whether this Mac has the Hermes app: asked each time, as it can be installed meanwhile. */
export function useHermesApp(): boolean {
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    let current = true
    void desktop?.hermesApp?.isInstalled().then((answer) => current && setInstalled(answer))
    return () => {
      current = false
    }
  }, [])
  return installed
}

export function HermesAppButton() {
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => desktop?.hermesApp?.openSettings()}>
      Open Hermes for More Settings
    </Button>
  )
}
