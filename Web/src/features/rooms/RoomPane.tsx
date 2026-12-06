/**
 * Placeholder for the port of UsualUI/Room/RoomPane.swift: a room's conversation and message box.
 * The shell draws the header (the room's name, which opens `RoomInfoPanel`) above it. The room's
 * contact ID is `roomContactId(roomId)`; read it with `useRoom`.
 */
import { ComingSoon } from '@/components/ComingSoon'

export function RoomPane(props: { gatewayId: string; roomId: string }) {
  return (
    <div className="flex h-full flex-col" data-gateway={props.gatewayId} data-room={props.roomId}>
      <ComingSoon title="The room’s conversation shows here." />
    </div>
  )
}
