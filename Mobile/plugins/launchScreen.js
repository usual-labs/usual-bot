// What iOS shows while the app starts: the Bot's face on the app's own background, light or dark, as the
// first screen has it. Expo's own is a storyboard, which can't follow the look without another package.
const { withDangerousMod, withInfoPlist } = require('expo/config-plugins')
const { cpSync, mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

/** The chat list's, `pane` in src/theme.ts. */
const background = { light: 'FFFFFF', dark: '141414' }
const info = { author: 'xcode', version: 1 }

const color = (hex) => ({ 'color-space': 'srgb', components: Object.fromEntries([...['red', 'green', 'blue'].map((name, index) => [name, `0x${hex.slice(index * 2, index * 2 + 2)}`]), ['alpha', '1.000']]) })

module.exports = (config) => {
  config = withInfoPlist(config, (mod) => {
    delete mod.modResults.UILaunchStoryboardName
    mod.modResults.UILaunchScreen = { UIImageName: 'LaunchMark', UIColorName: 'LaunchBackground' }
    return mod
  })
  return withDangerousMod(config, [
    'ios',
    (mod) => {
      const { projectRoot, platformProjectRoot, projectName } = mod.modRequest
      const assets = join(platformProjectRoot, projectName, 'Images.xcassets')
      const mark = join(assets, 'LaunchMark.imageset')
      const ground = join(assets, 'LaunchBackground.colorset')
      for (const folder of [mark, ground]) mkdirSync(folder, { recursive: true })
      cpSync(join(projectRoot, 'assets/launch-mark.png'), join(mark, 'mark.png'))
      writeFileSync(join(mark, 'Contents.json'), JSON.stringify({ images: [{ filename: 'mark.png', idiom: 'universal', scale: '3x' }], info }))
      const dark = [{ appearance: 'luminosity', value: 'dark' }]
      writeFileSync(join(ground, 'Contents.json'), JSON.stringify({ colors: [{ color: color(background.light), idiom: 'universal' }, { appearances: dark, color: color(background.dark), idiom: 'universal' }], info }))
      return mod
    }
  ])
}
