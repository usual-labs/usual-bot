/**
 * The shell a terminal tab shows. The pane's are this page's own (`mediaHub`). A window of its own asks the
 * main one for it, which goes on running it (`terminalRelay.ts`), and opens one itself when it can't.
 */
import { useEffect, useMemo, useState } from 'react'
import { isMovingBack } from '@/features/shell/ownWindows'
import { isOwnWindow } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import type { ShellModel } from '@/model/terminal/botTerminal'
import { findShell, type RelayedShell } from '@/model/terminal/terminalRelay'

export function useBotShell(gateway: GatewayModel, contact: Contact, id: string): ShellModel | null {
  const app = useApp()
  const isOwn = isOwnWindow()
  // The hub keeps one per tab, so a new contact object for the same Bot gives the same shell.
  const here = useMemo(() => (isOwn ? null : mediaHub(app).terminal(gateway, contact, id)), [isOwn, app, gateway, contact, id])
  const [moved, setMoved] = useState<ShellModel | null>(null)
  const contactId = contact.id
  useEffect(() => {
    if (!isOwn) return
    let shell: RelayedShell | null = null
    let isOver = false
    const find = async () => {
      const found = await findShell({ gatewayId: gateway.id, contactId, id })
      if (isOver) return found?.leave(true)
      shell = found
      found?.subscribe(() => {
        if (!found.isGone || shell !== found) return
        shell = null
        void find()
      })
      const bot = gateway.contact(contactId)
      setMoved(found ?? (bot && mediaHub(app).terminal(gateway, bot, id)))
    }
    const leave = () => shell?.leave(!isMovingBack())
    window.addEventListener('pagehide', leave)
    void find()
    return () => {
      isOver = true
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [isOwn, app, gateway, contactId, id])
  return isOwn ? moved : here
}
