/**
 * Features that follow a gateway for as long as it's the one in use, without a view open: the
 * routines feature reads which Bots have a routine running with each roster read, so the sidebar
 * shows them working. A feature registers here when its module loads; `GatewayModel.start` attaches
 * each one to a gateway with a link (not the demo), and `stop` detaches it.
 */
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export type GatewayAttachment = (model: GatewayModel) => (() => void) | void

const attachments: GatewayAttachment[] = []

export function attachToGateways(attachment: GatewayAttachment) {
  if (!attachments.includes(attachment)) attachments.push(attachment)
}

/** @internal Attaches every registered feature; returns how to detach them. */
export function attachFeatures(model: GatewayModel): Array<() => void> {
  return attachments.flatMap((attachment) => {
    try {
      const detach = attachment(model)
      return detach ? [detach] : []
    } catch (error) {
      console.error('[usual-bot] A gateway feature didn’t attach', error)
      return []
    }
  })
}
