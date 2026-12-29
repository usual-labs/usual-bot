// `pnpm package`: an arm64 Usual Bot.app in release/, with the web client's built files,
// the Swift helper and Apple's extensions inside. Signed with `USUALBOT_DESKTOP_SIGN` when it names a
// certificate, else ad hoc. It opens on this Mac; scripts/disk-image.mjs makes the one for other Macs.
// `--out=<folder>` puts it there instead: replacing an app that's open breaks it.
// A build that knows its version updates itself from our service (Services/updates), or a fork's own in
// `USUALBOT_DESKTOP_FEED`. One made from a checkout says 0.0.0 and doesn't.
import { appVersion, assemble, finish } from './app.mjs'
import { buildAll } from './build.mjs'
import { buildExtensions, buildHelper } from './native.mjs'

const id = 'labs.usual.UsualBot.desktop'
const out = process.argv.find((argument) => argument.startsWith('--out='))?.slice('--out='.length)
if (!process.argv.includes('--no-build')) buildAll()
const app = await assemble({ name: 'Usual Bot', id, version: appVersion, ...(out && { out }), helper: buildHelper(), extensions: buildExtensions({ id, version: appVersion }) })
const { identity, group } = finish(app, { id, feed: appVersion === '0.0.0' ? null : process.env.USUALBOT_DESKTOP_FEED?.trim() || 'https://bot.usual.dev/mac' })
console.log(`Usual Bot is in ${app}`)
if (!identity) console.log('Signed ad hoc: Share, the widget, Shortcuts and updates need a certificate (USUALBOT_DESKTOP_SIGN).')
else if (!group) console.log('Signed, but the certificate has no team, so its extensions can’t share with the app.')
