// `pnpm package`: an arm64 Usual Bot Desktop.app in release/, with the web client's built files,
// the Swift helper and Apple's extensions inside. Signed with `USUALBOT_DESKTOP_SIGN` when it names a
// certificate, else ad hoc. It opens on this Mac; scripts/disk-image.mjs makes the one for other Macs.
// `--out=<folder>` puts it there instead: replacing an app that's open breaks it.
// `USUALBOT_DESKTOP_FEED` is the address of the feed it updates from (scripts/make-update.mjs).
import { appVersion, assemble, finish } from './app.mjs'
import { buildAll } from './build.mjs'
import { buildExtensions, buildHelper } from './native.mjs'

const id = 'labs.usual.UsualBot.desktop'
const out = process.argv.find((argument) => argument.startsWith('--out='))?.slice('--out='.length)
if (!process.argv.includes('--no-build')) buildAll()
const app = await assemble({ name: 'Usual Bot Desktop', id, version: appVersion, ...(out && { out }), helper: buildHelper(), extensions: buildExtensions({ id, version: appVersion }) })
const { identity, group } = finish(app, { id, feed: process.env.USUALBOT_DESKTOP_FEED?.trim() || null })
console.log(`Usual Bot Desktop is in ${app}`)
if (!identity) console.log('Signed ad hoc: Share, the widget, Shortcuts and updates need a certificate (USUALBOT_DESKTOP_SIGN).')
else if (!group) console.log('Signed, but the certificate has no team, so its extensions can’t share with the app.')
