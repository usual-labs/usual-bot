/** The two apps on `/versions`: where each one's versions are, and what the page says about it. */
import { everyInstall } from './installs.js'
import { everyMac } from './mac.js'

export const apps = {
  iphone: {
    title: 'iPhone',
    noun: (count) => (count === 1 ? 'iPhone' : 'iPhones'),
    everyInstall,
    /** Its versions have no number, so the page goes by when each was published. */
    label: ({ at }, when) => when(at),
    withoutUpdate: { id: 'installed', label: 'As installed', words: 'No update since the app was installed', at: null },
    saysWhatFailed: true,
    canOfferAgain: false,
    publish: 'Run <code>pnpm publish-update</code> in Mobile/.',
    goesBack: (label) => `iPhones that have it go back to the one from ${label}, the next time the app is open and nobody is using it.`,
    goesBackWhen: 'when it’s next open',
    staysPut: 'iPhones that have it keep it until you publish a fix: there’s no version before it for this install.',
    offerAgain: 'To offer it again, publish it again from the Mac.',
    foot: 'Each iPhone counts once a day, when it looks for updates. Days are in UTC.'
  },
  mac: {
    title: 'Mac',
    noun: (count) => (count === 1 ? 'Mac' : 'Macs'),
    /** One line of versions: a Mac isn't tied to what it was first installed with. */
    async everyInstall(env, _url, stops) {
      const [newest, ...past] = await everyMac(env)
      return newest ? [{ runtime: null, newest, back: past.find(({ id }) => !stops.has(id)) ?? null, past }] : []
    },
    label: ({ id }) => id,
    withoutUpdate: null,
    saysWhatFailed: false,
    canOfferAgain: true,
    publish: 'Run <code>pnpm publish-update</code> in Desktop/.',
    goesBack: (label) => `Macs that have it download ${label} within the hour and ask to restart. It also comes back when the app is next quit.`,
    goesBackWhen: 'within the hour',
    staysPut: 'Macs that have it keep it until you publish a fix: there’s no version before it.',
    offerAgain: 'You can offer it again here.',
    foot: 'Each Mac counts once a day, when it looks for updates. Days are in UTC.'
  }
}
