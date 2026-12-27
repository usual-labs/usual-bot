// Files of the web client that the phone has its own for, for Metro (metro.config.js) and the tests
// (jest.config.js, test/resolver.js). tsconfig.json lists the `@/` ones again for the types.
const path = require('node:path')

const here = (file) => path.join(__dirname, 'src', file)
const web = path.join(__dirname, '..', 'Web')
const server = path.join(web, 'server') + path.sep
const vendor = path.join(web, 'vendor') + path.sep

const files = {
  // Calls go to the gateway, not to our server.
  '@/api': here('phone/api.ts'),
  '@/lib/desktop': here('phone/device.ts'),
  '@/lib/page': here('phone/page.ts'),
  '@/lib/idle': here('phone/idle.ts'),
  // The offline copy's database.
  idb: here('phone/idb.ts'),
  // Icons for the web's screens, which some logic files name.
  'lucide-react': here('stubs/lucide.js')
}

/** The phone's own file for what `from` asks for as `name`, if it has one. */
exports.standIn = (name, from) => (name === './device.js' && from.startsWith(server) ? here('phone/device.ts') : files[name])

/** Hermes's client and the server name their TypeScript files as they'd be once built. */
exports.namesBuiltFile = (name, from) => name.startsWith('.') && name.endsWith('.js') && (from.startsWith(vendor) || from.startsWith(server))
