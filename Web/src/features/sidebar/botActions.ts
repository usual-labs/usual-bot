/**
 * Port of HermesKit/Stores/AppModel+Bots.swift's `hideBot`, as an adapter beside the sidebar until
 * `GatewayModel` has it: the sidebar's Hide Bot needs it now. Move it to the model when the Bot
 * editing port adds `hideBot`/`showBot` there, and call that instead.
 *
 * Takes a Bot out of the sidebar on every device, and the official app's too. It keeps working:
 * its routines run, it replies in rooms, and its chat is kept. Its notifications stop, as the push
 * plugin reads the same setting.
 */
import { errorWords } from '@/gateway/errors'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { BotMetaWrite } from '@/model/roster/botMetaWrite'

export async function hideBot(gateway: GatewayModel, contact: Contact) {
  const listed = gateway.contacts.find((item) => item.id === contact.id)
  if (!listed || listed.kind !== 'agent') return
  if (!gateway.isDemo) {
    const link = gateway.onlineLink
    if (!link) throw new Error(errorWords.notConnected)
    await BotMetaWrite.setHidden(link, profileOf(listed), true)
  }
  // A roster read that started before the write would list it again.
  gateway.rosterHolds.setHidden(listed.id, true)
  gateway.contacts = gateway.contacts.filter((item) => item.id !== listed.id)
  gateway.hiddenBots = [...gateway.hiddenBots.filter((item) => item.id !== listed.id), listed]
  if (gateway.visibleContactId === listed.id) gateway.setVisibleContact(null)
  gateway.sidebarChanged()
}
