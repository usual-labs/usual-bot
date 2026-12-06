/**
 * Placeholder for the port of UsualUI/Room/RoomInfo.swift (`RoomPanel`): a room's details, members
 * and settings. The shell shows it in the side panel on a wide page (`/r/:roomId/info`) and as a
 * page of its own on a phone, with the close or back button already drawn.
 */
import { ComingSoon } from '@/components/ComingSoon'

export function RoomInfoPanel(props: { gatewayId: string; roomId: string }) {
  return (
    <div data-gateway={props.gatewayId} data-room={props.roomId} className="h-full">
      <ComingSoon title="The room’s details show here." />
    </div>
  )
}
