const path = require('node:path')
const { namesBuiltFile, standIn } = require('../standIns')

/** What metro.config.js does for relative names in the web's server and Hermes's client. */
module.exports = (name, options) => {
  const from = options.basedir + path.sep
  return standIn(name, from) ?? options.defaultResolver(namesBuiltFile(name, from) ? name.slice(0, -3) : name, options)
}
