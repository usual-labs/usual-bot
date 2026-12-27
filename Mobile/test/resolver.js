const path = require('node:path')
const { namesBuiltFile, standIn } = require('../standIns')

/** What metro.config.js does for the phone's own files, and for relative names in the web's server and Hermes's client. */
module.exports = (name, options) => {
  const from = options.basedir + path.sep
  const instead = standIn(name, from)
  if (instead) return instead
  return options.defaultResolver(namesBuiltFile(name, from) ? name.slice(0, -3) : name, options)
}
