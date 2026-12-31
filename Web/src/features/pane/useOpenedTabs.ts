/** The tabs Bots open by themselves, in the main window. */
import { useEffect, useRef } from 'react'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { followOpenedTabs } from '@/model/pane/openedTabs'
import { panesOf } from '@/model/pane/panes'

/** `hasRoom`: the pane fits beside the chat. */
export function useOpenedTabs(gateway: GatewayModel, isPhone: boolean, hasRoom: boolean) {
  const room = useRef(hasRoom)
  useEffect(() => {
    room.current = hasRoom
  }, [hasRoom])
  useEffect(() => followOpenedTabs(gateway, isPhone ? { kind: 'phone' } : { kind: 'pane', hasRoom: () => room.current, isInUse: () => panesOf(gateway).isInUse }), [gateway, isPhone])
}
