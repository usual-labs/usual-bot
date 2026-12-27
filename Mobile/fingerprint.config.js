// What makes a native build a different one, so screens made for one don't go to another (`runtimeVersion`
// in app.json). ios/ is made from app.json and the packages, which count already.
module.exports = {
  ignorePaths: ['ios/**/*', 'android/**/*'],
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore']
}
