// The oldest iOS it runs on, as Usual Bot's own. Expo's default is older than what the modules use.
const { withPodfileProperties, withXcodeProject } = require('expo/config-plugins')

module.exports = (config, { version }) => {
  config = withPodfileProperties(config, (mod) => {
    mod.modResults['ios.deploymentTarget'] = version
    return mod
  })
  return withXcodeProject(config, (mod) => {
    const configurations = mod.modResults.pbxXCBuildConfigurationSection()
    for (const item of Object.values(configurations)) if (item.buildSettings?.IPHONEOS_DEPLOYMENT_TARGET) item.buildSettings.IPHONEOS_DEPLOYMENT_TARGET = version
    return mod
  })
}
