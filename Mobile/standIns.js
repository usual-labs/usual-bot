// Files in Web/ that the phone has its own for, for Metro (metro.config.js) and the tests
// (jest.config.js, test/resolver.js). tsconfig.json lists the `@/` ones again for the types.
const path = require('node:path')

const here = (file) => path.join(__dirname, 'src', file)
const web = path.join(__dirname, '..', 'Web')
const server = path.join(web, 'server') + path.sep
const vendor = path.join(web, 'vendor') + path.sep
const shared = path.join(web, 'shared') + path.sep
const webSource = path.join(web, 'src') + path.sep

const files = {
  // Calls go to the gateway, not to our server.
  '@/api': here('phone/api.ts'),
  '@/lib/desktop': here('phone/device.ts'),
  '@/lib/page': here('phone/page.ts'),
  '@/lib/idle': here('phone/idle.ts'),
  // The offline copy's database.
  idb: here('phone/idb.ts'),
  // An icon here is its name, which `kit/symbols.ts` turns into one of Apple's.
  'lucide-react': here('stubs/lucide.js'),
  // Says it with VoiceOver.
  '@/components/announce': here('phone/announce.ts')
}

/**
 * What the web's own screens are drawn with. A web file can have a menu's choices or a card's words
 * beside the page that shows them: the phone takes the words and draws them itself, so these are
 * never drawn, only loaded. BotEditing and RoomEditing add to a row's menu: the phone's own do here
 * (`bots/editBot.tsx`, `rooms/editRoom.tsx`). ShellContext is what the page's window holds, its call
 * among them.
 */
const webParts = '^@/(components/(ui/.*|avatar/(AgentAvatar|Badges)|IconButton|CopyButton|QRCode|ComingSoon|RowBoundary)|features/(profile/BotEditing|rooms/RoomEditing|shell/ShellContext))$'
const webOnly = new RegExp(`${webParts}|^(sonner|react-router|radix-ui|streamdown|cmdk|class-variance-authority|clsx|tailwind-merge|react-dom)($|/)|^@(streamdown|dnd-kit|radix-ui|xterm|novnc)/|\\.css$|\\?raw$`)
exports.webParts = webParts

/** The phone's own file for what `from` asks for as `name`, if it has one. */
exports.standIn = (name, from) => {
  if (name === './device.js' && from.startsWith(server)) return here('phone/device.ts')
  return files[name] ?? (from.startsWith(webSource) && webOnly.test(name) ? here('stubs/web.js') : undefined)
}

/** Hermes's client, the server and what it shares with the page name their TypeScript files as they'd be once built. */
exports.namesBuiltFile = (name, from) => name.startsWith('.') && name.endsWith('.js') && [vendor, server, shared].some((folder) => from.startsWith(folder))
