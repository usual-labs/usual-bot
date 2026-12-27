import { linkStatusText } from '@/gateway/linkStatus'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** What the gateway's status row says, as `connectionStatus` words it. */
export function connectionStatus(gateway: GatewayModel): string {
  const state = gateway.linkState
  if (state.kind === 'online') return gateway.details?.isHealthy === false ? 'Connected, some parts need attention' : 'Connected'
  if (state.kind === 'connecting') return 'Connecting…'
  return `Offline, retrying… ${linkStatusText(state)}`
}
