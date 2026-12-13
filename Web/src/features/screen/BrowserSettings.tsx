/**
 * Port of UsualUI/Settings/BrowserSettings.swift: how a Bot's browser is shown in this browser.
 * One choice for every Bot, kept per browser; an open browser view picks it up straight away.
 */
import { useState } from 'react'
import { browserPictureChanged } from '@/features/screen/BrowserView'
import { SettingsPicker, SettingsSection } from '@/features/voice/SettingsParts'
import { saveBrowserPicture, savedBrowserPicture, type BrowserPicture } from '@/model/screen/botBrowser'
import { isDesktop } from '@/lib/desktop'

export function BrowserSettings() {
  const [picture, setPicture] = useState(savedBrowserPicture)
  const save = (next: BrowserPicture) => {
    saveBrowserPicture(next)
    setPicture(next)
    window.dispatchEvent(new Event(browserPictureChanged))
  }
  return (
    <SettingsSection
      title="Bot’s Browser"
      footer={`For watching a Bot’s browser ${isDesktop ? 'in Usual Bot' : 'in this browser'}. Best is lossless and several times bigger than Standard. 2× makes text sharper on high-resolution screens and uses about four times the data. Neither changes the Bot’s browser.`}
    >
      <SettingsPicker
        label="Picture quality"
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
