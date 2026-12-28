// The Swift that has to be in the app's own Xcode project, which Expo makes again each time: Siri and
// Shortcuts in the app's target, where iOS looks for them, and the share sheet, what opens sealed
// notifications and the widgets as targets beside it.
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins')
const { cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { basename, join } = require('node:path')

const extensions = [
  {
    name: 'UsualBotTrialShare',
    id: 'Share',
    plist: 'native/share/Info.plist',
    rights: 'native/share/Share.entitlements',
    // The app has the second as a module; the extension, which has none of Expo, as a file of its own.
    sources: ['native/share/ShareViewController.swift', 'modules/share-box/ios/SharedBox.swift']
  },
  {
    name: 'UsualBotTrialPush',
    id: 'Push',
    plist: 'native/push/Info.plist',
    rights: 'native/push/Push.entitlements',
    // The Usual Bot app's own, as it is, and where the trial keeps the Bot's picture.
    sources: [...['NotificationService', 'NotificationPictures', 'OnceDelivery'].map((name) => `../NotificationService/${name}.swift`), 'native/push/PictureFolder.swift']
  },
  {
    name: 'UsualBotTrialWidgets',
    id: 'Widgets',
    plist: 'native/widgets/Info.plist',
    rights: 'native/widgets/Widgets.entitlements',
    // The Usual Bot app's own, drawing what `SharedGlance.swift` has under the same names, and a Bot's timers.
    sources: ['../Widgets/GlanceWidget.swift', '../Widgets/UsualBotWidgets.swift', 'native/widgets/TrialWidgets.swift', 'native/widgets/AlarmActivity.swift', 'modules/phone-data/ios/PhoneAlarmLook.swift', 'modules/share-box/ios/SharedGlance.swift', 'modules/share-box/ios/SharedBox.swift']
  }
]
/** Its package isn't here: what a copied file takes from it is written again beside it. */
const missing = /^\s*import HermesKit\n/gm
/** The trial's widgets have their own (`TrialWidgets.swift`), and a target takes one. */
const starts = /^@main\n(?=struct UsualBotWidgets)/m
const intents = 'native/app/ShortcutIntents.swift'
/** What a source is called in its target: the project takes one file of a name, and two targets share some. */
const copied = (id, file) => `${id}${basename(file)}`

module.exports = (config, { iosVersion }) => {
  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      const { projectRoot, platformProjectRoot, projectName } = mod.modRequest
      cpSync(join(projectRoot, intents), join(platformProjectRoot, projectName, basename(intents)))
      for (const { name, id, plist, rights, sources } of extensions) {
        mkdirSync(join(platformProjectRoot, name), { recursive: true })
        for (const file of [plist, rights]) cpSync(join(projectRoot, file), join(platformProjectRoot, name, basename(file)))
        for (const file of sources) writeFileSync(join(platformProjectRoot, name, copied(id, file)), readFileSync(join(projectRoot, file), 'utf8').replace(missing, '').replace(starts, ''))
      }
      return mod
    }
  ])
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults
    const { projectName } = mod.modRequest
    const groups = project.hash.project.objects.PBXGroup
    const groupKey = (name) => Object.keys(groups).find((key) => !key.endsWith('_comment') && (groups[key].name === name || groups[key].path === name))
    if (project.pbxTargetByName(extensions[0].name)) return mod

    project.addSourceFile(`${projectName}/${basename(intents)}`, { target: project.getFirstTarget().uuid }, groupKey(projectName))

    // Adding a target writes to these, and a project with one target has neither.
    project.hash.project.objects.PBXTargetDependency ??= {}
    project.hash.project.objects.PBXContainerItemProxy ??= {}
    for (const { name, id, rights, sources } of extensions) {
      const files = sources.map((file) => copied(id, file))
      const target = project.addTarget(name, 'app_extension', name, `${config.ios.bundleIdentifier}.${id}`)
      project.addBuildPhase(files, 'PBXSourcesBuildPhase', 'Sources', target.uuid)
      project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid)
      project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid)
      // Without Info.plist: the project takes one file of a name, and there are two.
      const group = project.addPbxGroup(files, name, name)
      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup)

      for (const { buildSettings } of Object.values(project.pbxXCBuildConfigurationSection())) {
        if (buildSettings?.PRODUCT_NAME !== `"${name}"`) continue
        Object.assign(buildSettings, {
          INFOPLIST_FILE: `${name}/Info.plist`,
          CODE_SIGN_ENTITLEMENTS: `${name}/${basename(rights)}`,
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
    }
    return mod
  })
}
