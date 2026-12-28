// What makes a native build a different one, so screens made for one don't go to another (`runtimeVersion`
// in app.json). ios/ is made from app.json and the packages, which count already. A patch counts too,
// unless it's here: one that changes only JavaScript can go out as an update.
module.exports = {
  ignorePaths: ['ios/**/*', 'android/**/*', 'patches/@legendapp__list@*.patch'],
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore']
}
