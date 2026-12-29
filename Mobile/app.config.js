// `app.json` with this release's numbers, which nobody types (docs/agents/decisions.md, "One number for
// every app and the plugin").
const { releaseNumbers } = require('../scripts/release-numbers.mjs')

module.exports = ({ config }) => {
  const { version, build } = releaseNumbers()
  return { ...config, version, ios: { ...config.ios, buildNumber: build ?? '1' } }
}
