/** Who the last quick message went to, for each gateway: the ⌥Space panel starts there, and push to talk follows it. */
import { local } from '@/lib/storage'

const key = (gatewayId: string) => `quickRecipient.${gatewayId}`

export const quickRecipient = {
  get: (gatewayId: string) => local.get(key(gatewayId)),
  set: (gatewayId: string, contactId: string) => local.set(key(gatewayId), contactId)
}
