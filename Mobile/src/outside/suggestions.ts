/** Tells iOS whom you write to, so the share sheet's top row has them. It stays on the phone, and says nothing of what you wrote. */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { native } from '../../modules/phone-parts'
import { drawnPicture } from './pictures'

export async function noteMessaged(gateway: GatewayModel, chat: string) {
  const contact = gateway.contact(chat)
  if (!native?.messaged || gateway.isDemo || !contact) return
  const picture = await drawnPicture(gateway, contact)
  await native.messaged({ conversation: `${gateway.id}/${chat}`, name: contact.name, isRoom: contact.kind === 'room', ...(picture ? { picture } : {}) })
}

GatewayStore.onWipe(async (gatewayId) => native?.forgetMessaged?.(gatewayId))
