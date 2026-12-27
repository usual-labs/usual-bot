/** Made-up files in the Mac app's own formats, for the rehearsal (`moveOver.ts`) and its tests. Nobody's. */
import { draftsFile, type MacFiles } from '@/model/watch/moveOver'

const home = 'http://100.101.102.103:9119'
const cloud = 'https://hermes.example.com'

/** `chats` is how many chats have something in each gateway's file: a heavy user's few hundred shows how long it takes. */
export async function sampleFiles(chats = 3): Promise<MacFiles> {
  const ids = Array.from({ length: chats }, (_, index) => (index === 0 ? 'default' : index === 1 ? 'room:planning' : `helper-${index}`))
  const byChat = <T>(make: (id: string, index: number) => T) => Object.fromEntries(ids.map((id, index) => [id, make(id, index)]))
  const newer = {
    texts: byChat((_, index) => `A draft that isn’t finished yet, number ${index + 1}`),
    quotes: byChat(() => [{ author: 'Juno', excerpt: 'Which day suits you?', mention: '@Juno', lines: ['Which day suits you?'], note: 'Thursday' }, { author: 'You', excerpt: 'The list', lines: ['Milk', 'Bread'], note: '' }]),
    outbox: {
      default: [
        { id: 'out-1', text: 'Written on the train', isHeld: false, outbox: 'waiting' },
        { id: 'out-2', text: 'With a picture', isHeld: false, uploaded: [{ kind: 'image', path: '/home/h/.hermes/images/plan.png' }], outbox: 'failed', failure: 'The gateway didn’t take it.' },
        { id: 'out-3', text: 'On its way', isHeld: false, outbox: 'sending' }
      ]
    },
    // 12 June 2026, 09:30 UTC, counted from 2001.
    pins: byChat((_, index) => [{ rowID: 40 + index, date: 802_949_400, key: 'thelauncheson3march', author: 'Juno', excerpt: 'The launch is on 3 March.' }])
  }
  return {
    drafts: {
      [await draftsFile(home)]: JSON.stringify(newer),
      // Written before quotes were kept: the texts alone.
      [await draftsFile(cloud)]: JSON.stringify({ default: 'An older draft', scout: '   ' })
    },
    defaults: {
      gateways: JSON.stringify([
        { id: 'made-up-home', address: { baseURL: home }, name: 'Home', notifies: true, remembered: {} },
        { id: 'made-up-cloud', address: { baseURL: cloud }, notifies: false, remembered: { selectedContact: 'scout', pushToTalkRecipient: 'scout' }, cloud: { home: 'made-up-home', machine: 'machine-1', account: 'account-1' } }
      ]),
      gatewayAddress: home,
      selectedContact: 'default',
      appearance: 'dark',
      advancedView: true,
      commandReturnToSend: false,
      notificationSound: false,
      pushToTalkKey: 'fn',
      callSpeed: 1.2,
      zoom: 2
    }
  }
}
