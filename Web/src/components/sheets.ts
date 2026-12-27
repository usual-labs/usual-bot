/** How many dialogs are up, for what waits behind them (Usual Bot Desktop's menu bar). */
import { useEffect } from 'react'
import { Observable } from '@/model/observable'

class OpenSheets extends Observable {
  count = 0

  opened(): () => void {
    this.count += 1
    this.changed()
    return () => {
      this.count -= 1
      this.changed()
    }
  }
}

export const openSheets = new OpenSheets()

/** For what a dialog draws while it's up. */
export function useCountsAsSheet() {
  useEffect(() => openSheets.opened(), [])
}
