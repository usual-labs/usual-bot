// The phone runs the web client's own logic from Web/src: this says where those files are, and gives
// the few that expect a browser something that works here.
const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

const root = path.join(__dirname, '..')
const web = path.join(root, 'Web')
const artwork = path.join(root, 'Packages/UsualUI/Sources/UsualUI/Resources')

const config = getDefaultConfig(__dirname)
config.watchFolders = [path.join(web, 'src'), path.join(web, 'server'), path.join(web, 'shared'), path.join(web, 'vendor'), artwork]

const folders = [
  ['@vendor/hermes/', path.join(web, 'vendor/hermes')],
  ['@shared/', path.join(web, 'shared')],
  ['@server/', path.join(web, 'server')],
  ['@artwork/', artwork],
  ['@/', path.join(web, 'src')]
]
const { namesBuiltFile, standIn } = require('./standIns')
const fromHere = path.join(__dirname, 'index.ts')

config.resolver.resolveRequest = (context, name, platform) => {
  const instead = standIn(name, context.originModulePath)
  if (instead) return { type: 'sourceFile', filePath: instead }
  // The microphone's audio worklet, a browser's.
  if (name.includes('.worklet.js?')) return { type: 'empty' }
  const folder = folders.find(([prefix]) => name.startsWith(prefix))
  if (folder) return context.resolveRequest(context, path.join(folder[1], name.slice(folder[0].length)), platform)
  // Hermes's client and the server name their TypeScript files as they'd be once built.
  if (namesBuiltFile(name, context.originModulePath)) return context.resolveRequest(context, name.slice(0, -3), platform)
  // Packages that files outside Mobile/ ask for come from here, so there's one React.
  if (!name.startsWith('.') && !path.isAbsolute(name) && !context.originModulePath.startsWith(__dirname + path.sep)) return context.resolveRequest({ ...context, originModulePath: fromHere }, name, platform)
  return context.resolveRequest(context, name, platform)
}

module.exports = config
