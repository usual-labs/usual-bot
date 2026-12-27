/**
 * What Usual Bot Desktop's trials add to the page, over everything (StartHosts.tsx): the log's
 * watchers that need the app's model, and in the main window its side of the other windows. Loaded
 * only in the app.
 */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { SendToSheet } from '@/features/installed/SendToSheet'
import { contactPath } from '@/features/shell/routes'
import { quickRecipient } from '@/features/trials/quickRecipient'
import { runMainDesk } from '@/features/trials/mainDesk'
import { desktopTrials } from '@/lib/desktop'
import { isOwnWindow, ownWindowKind } from '@/lib/ownWindow'
import { useActiveGateway, useApp } from '@/model/react'
import { pushToTalkChoices } from '@/model/voice/pushToTalkKey'
import type { SharedItem } from '@/model/share/shared'
import { watchChats } from '@/model/watch/chatWatch'
import { watchApp } from '@/model/watch/gatewayWatch'
import { watchVoice } from '@/model/watch/voiceWatch'

export default function DesktopHosts() {
  const app = useApp()
  const gateway = useActiveGateway()
  const navigate = useNavigate()
  const go = useRef(navigate)
  useEffect(() => {
    go.current = navigate
  })
  const [shared, setShared] = useState<{ item: SharedItem; problem?: string } | null>(null)

  useEffect(() => {
    pushToTalkChoices.lastRecipient = quickRecipient.get
    const stops = [watchApp(app), watchVoice()]
    // A Bot's computer and its browser have no chat to wait for.
    if (!isOwnWindow() || ownWindowKind() === 'chat') stops.push(watchChats(app))
    if (desktopTrials?.window === 'main') stops.push(runMainDesk({ bridge: desktopTrials, app, navigate: (path) => void go.current(path), choose: (item, problem) => setShared({ item, problem }) }))
    return () => stops.forEach((stop) => stop())
  }, [app])

  // Shared before you signed in, it waits.
  if (!shared || !gateway) return null
  return <SendToSheet gateway={gateway} item={shared.item} why={shared.problem} open={(id) => void navigate(contactPath(gateway.id, id))} close={() => setShared(null)} />
}
