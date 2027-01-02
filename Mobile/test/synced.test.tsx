import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { ActionSheetIOS, Alert } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { labs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'
import { syncedOf } from '@/model/settings/Synced'
import App from '../App'
import { startDemo } from '../src/brain'
import { openSettings } from '../src/settings/Settings'

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  jest.restoreAllMocks()
  labs.setShades(false)
  app.stop()
})

const pressText = async (words: string) => act(async () => fireEvent.press((await screen.findAllByText(words)).at(-1)!))
async function open(...words: string[]) {
  await render(<App app={app} />)
  await act(async () => openSettings(() => {}))
  await screen.findByText('Help & About')
  for (const word of words) await pressText(word)
}
const synced = () => syncedOf(app.active!)

it('lists what can sync in Settings › General, without what only the Mac has', async () => {
  await open('General', 'Synced settings')
  expect(await screen.findByText('Same on all your devices')).toBeTruthy()
  expect(screen.queryByText('Routines calendar')).toBeNull()
  await pressText('Sync All')
  expect(synced().count).toBe(synced().settings.length)
  await pressText('Sync None')
  expect(synced().count).toBe(0)
})

it('syncs a menu’s setting from the menu, and a switch’s as you hold it', async () => {
  await open('Labs')
  const pick = (choice: string) => jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, chosen) => chosen(options.options.findIndex((option) => option.replace('✓ ', '') === choice)))
  pick('All My Devices')
  await act(async () => fireEvent.press((await screen.findAllByLabelText(/^Bot status/)).at(-1)!))
  expect(synced().isSynced('statusPlace')).toBe(true)
  await act(async () => fireEvent((await screen.findAllByText('Posts from X')).at(-1)!, 'longPress'))
  expect(synced().isSynced('xPosts')).toBe(true)
  expect((await screen.findAllByLabelText('Posts from X, synced')).length).toBeGreaterThan(0)
  pick('Only This iPhone')
  await act(async () => fireEvent((await screen.findAllByText('Posts from X')).at(-1)!, 'longPress'))
  expect(synced().isSynced('xPosts')).toBe(false)
})

it('asks before a key goes from every device', async () => {
  labs.setShades(true)
  await open('Labs')
  await act(async () => synced().choose(['shades'], true))
  const remove = jest.spyOn(scoringKeys, 'remove')
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  await pressText('Remove Key')
  expect(alert.mock.calls[0]![0]).toBe('Remove this key from all your devices?')
  expect(remove).not.toHaveBeenCalled()
})
