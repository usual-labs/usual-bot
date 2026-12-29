// What makes a native build a different one, so screens made for one don't go to another (`runtimeVersion`
// in app.json). ios/ is made from app.json and the packages, which count already. Its number doesn't make a
// build another one: new screens go to every release they fit. native/ is ours, put in the project by
// plugins/native.js, so Expo doesn't know it.
module.exports = {
  extraSources: [{ type: 'dir', filePath: 'native', reasons: ['native'] }],
  ignorePaths: ['ios/**/*', 'android/**/*'],
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore', 'ExpoConfigVersions']
}
