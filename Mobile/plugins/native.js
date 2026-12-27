// The Swift that has to be in the app's own Xcode project, which Expo makes again each time: Siri and
// Shortcuts in the app's target, where iOS looks for them, and the share sheet as a target beside it.
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins')
const { cpSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

const share = 'UsualBotTrialShare'
/** From the repository's place to the project's. */
const copies = [
  ['native/app/ShortcutIntents.swift', (app) => join(app, 'ShortcutIntents.swift')],
  ['native/share/ShareViewController.swift', () => join(share, 'ShareViewController.swift')],
  ['native/share/Info.plist', () => join(share, 'Info.plist')],
  // The app has it as a module; the extension, which has none of Expo, as a file of its own.
  ['modules/share-box/ios/SharedBox.swift', () => join(share, 'SharedBox.swift')]
]

module.exports = (config, { iosVersion }) => {
  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      const { projectRoot, platformProjectRoot, projectName } = mod.modRequest
      mkdirSync(join(platformProjectRoot, share), { recursive: true })
      for (const [from, to] of copies) cpSync(join(projectRoot, from), join(platformProjectRoot, to(projectName)))
      return mod
    }
  ])
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults
    const { projectName } = mod.modRequest
    const groups = project.hash.project.objects.PBXGroup
    const groupKey = (name) => Object.keys(groups).find((key) => !key.endsWith('_comment') && (groups[key].name === name || groups[key].path === name))
    if (project.pbxTargetByName(share)) return mod

    project.addSourceFile(`${projectName}/ShortcutIntents.swift`, { target: project.getFirstTarget().uuid }, groupKey(projectName))

    // Adding a target writes to these, and a project with one target has neither.
    project.hash.project.objects.PBXTargetDependency ??= {}
    project.hash.project.objects.PBXContainerItemProxy ??= {}
    const target = project.addTarget(share, 'app_extension', share, `${config.ios.bundleIdentifier}.Share`)
    project.addBuildPhase(['ShareViewController.swift', 'SharedBox.swift'], 'PBXSourcesBuildPhase', 'Sources', target.uuid)
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid)
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid)
    const group = project.addPbxGroup(['ShareViewController.swift', 'SharedBox.swift', 'Info.plist'], share, share)
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup)

    for (const { buildSettings } of Object.values(project.pbxXCBuildConfigurationSection())) {
      if (buildSettings?.PRODUCT_NAME !== `"${share}"`) continue
      Object.assign(buildSettings, {
        INFOPLIST_FILE: `${share}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: iosVersion,
        TARGETED_DEVICE_FAMILY: '"1"',
        SWIFT_VERSION: '5.0',
        CODE_SIGN_STYLE: 'Automatic',
        MARKETING_VERSION: config.version,
        CURRENT_PROJECT_VERSION: '1',
        GENERATE_INFOPLIST_FILE: 'NO',
        APPLICATION_EXTENSION_API_ONLY: 'YES'
      })
    }
    return mod
  })
}
