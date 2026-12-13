/**
 * Port of RootView.swift's `routinesButton` and the iPhone list's Routines button: every Bot's
 * routines, with the Inbox's unread count. On the web it opens the Routines page, and shows pressed
 * while that page is open.
 */
import { Clock } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { routineInbox } from '@/model/routines/inbox'
import { InboxBadge } from '@/features/routines/InboxView'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'

export function RoutinesButton({ gateway, look = 'round', size = 36 }: { gateway: GatewayModel; look?: 'round' | 'plain'; size?: number }) {
  const navigation = useShellNavigation()
  const open = useShellRoute().kind === 'routines'
  const unread = useModel(routineInbox(gateway)).unreadCount
  return (
    <IconButton
      label="Routines"
      tip={unread > 0 ? `Routines: ${unread} unread in the Inbox` : 'Routines: every Bot’s, and when they run'}
      icon={Clock}
      look={look}
      size={size}
      pressed={open}
      aria-description={unread > 0 ? `${unread} unread in the Inbox` : undefined}
      onClick={() => (open ? navigation.closeRoutines() : navigation.openRoutines())}
      badge={<InboxBadge count={unread} />}
    />
  )
}
