// What makes a native build a different one, so screens made for one don't go to another (`runtimeVersion`
// in app.json). ios/ is made from app.json and the packages, which count already. Its number doesn't make a
// build another one: new screens go to every release they fit.
module.exports = {
  ignorePaths: ['ios/**/*', 'android/**/*'],
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore', 'ExpoConfigVersions']
}
