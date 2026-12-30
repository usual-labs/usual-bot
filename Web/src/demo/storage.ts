/** Made-up storage for Settings › Storage. The first look measures for a moment, as a gateway does. */
import { registerDemo } from '@/demo/registry'
import { profileOf } from '@/model/contact'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { GatewayStorage, type StorageReading } from '@/model/storage/GatewayStorage'

const MB = 1_000_000
/** Chats, files, skills, temporary, everything else. */
const sizes: Record<string, [number, number, number, number, number]> = {
  forge: [410, 820, 60, 190, 20],
  atlas: [280, 460, 60, 90, 10],
  default: [310, 120, 90, 340, 0],
  scribe: [90, 240, 60, 20, 5]
}

registerDemo((model, { now }) => {
  const contacts = () => [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent')
  let asked = 0
  profileFeatures(model).storage = new GatewayStorage(contacts, async (): Promise<StorageReading> => {
    asked += 1
    const isWhole = asked > 1
    return {
      measuring: !isWhole,
      measured_at: isWhole ? now / 1000 : null,
      hermes: isWhole ? 3_200 * MB : null,
      free: 84_000 * MB,
      bots: contacts().map((contact) => {
        const [chats, files, skills, temporary, other] = (sizes[profileOf(contact)] ?? [40, 15, 60, 12, 3]).map((size) => size * MB) as [number, number, number, number, number]
        return { bot: profileOf(contact), bytes: chats + files + skills + temporary + other, chats, files, skills, temporary, other }
      })
    }
  })
})
