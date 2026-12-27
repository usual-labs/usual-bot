/**
 * Port of UsualUI/Settings/BrowserSettings.swift: how a Bot's browser is shown in this browser.
 * One choice for every Bot, kept per browser; an open browser view picks it up straight away.
 */
import { useState } from 'react'
import { browserPictureChanged } from '@/features/screen/BrowserView'
import { SettingsPicker, SettingsSection } from '@/features/voice/SettingsParts'
import { saveBrowserPicture, savedBrowserPicture, type BrowserPicture } from '@/model/screen/botBrowser'

export function BrowserSettings() {
  const [picture, setPicture] = useState(savedBrowserPicture)
  const save = (next: BrowserPicture) => {
    saveBrowserPicture(next)
    setPicture(next)
    window.dispatchEvent(new Event(browserPictureChanged))
  }
  return (
    // Says these change only the picture here, not the Bot's browser.
    <SettingsSection title="Watching a Bot’s browser">
      <SettingsPicker
        label="Picture quality"
        note="Best is lossless and uses several times the data."
        value={picture.quality}
        onChange={(quality) => save({ ...picture, quality: quality as BrowserPicture['quality'] })}
        choices={[
          { value: 'dataSaver', label: 'Data Saver' },
          { value: 'standard', label: 'Standard' },
          { value: 'best', label: 'Best' }
        ]}
      />
      <SettingsPicker
        label="Pixel density"
        note="2× is sharper on high-resolution screens and uses about 4× the data."
        value={String(picture.density)}
        onChange={(density) => save({ ...picture, density: density === '2' ? 2 : 1 })}
        choices={[
          { value: '1', label: '1×' },
          { value: '2', label: '2×' }
        ]}
      />
    </SettingsSection>
  )
}
