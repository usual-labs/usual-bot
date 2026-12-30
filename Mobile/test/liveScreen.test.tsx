import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { AppModel } from '@/model/AppModel'
import { labs } from '@/model/settings/labs'
import App from '../App'
import { startDemo } from '../src/brain'
import { navigation, openChat } from '../src/navigation'
import { openSettings } from '../src/settings/Settings'

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  labs.setLiveScreen(false)
  app.stop()
})

async function openErrands() {
  app.switchTo(app.gateways.find((gateway) => gateway.name === 'Home')!.id)
  await render(<App app={app} />)
  await act(async () => openChat('errands', app.active!.contact('errands')!.name))
  await screen.findByHintText('Shows routines and details')
}

it('is turned on in Settings › Labs', async () => {
  await render(<App app={app} />)
  await act(async () => openSettings(() => {}))
  await act(async () => fireEvent.press((await screen.findAllByText('Labs')).at(-1)!))
  await act(async () => fireEvent((await screen.findAllByLabelText('Show a Bot’s screen in its chat')).at(-1)!, 'valueChange', true))
  expect(labs.liveScreen).toBe(true)
})

it('leaves the ask over the message box while it’s off', async () => {
  await openErrands()
  expect(await screen.findByText('Tell Errands to Carry On')).toBeTruthy()
  expect(screen.queryByTestId('live-screen')).toBeNull()
})

it('asks in the chat, then shows the screen while the Bot carries on', async () => {
  labs.setLiveScreen(true)
  await openErrands()
  expect(await screen.findByText('Action needed')).toBeTruthy()
  expect(screen.queryByText('Tell Errands to Carry On')).toBeNull()
  await act(async () => fireEvent.press(screen.getByText('I’m Done')))
  await waitFor(() => expect(screen.queryByTestId('live-screen')).toBeNull())
  await waitFor(() => expect(screen.getByTestId('live-screen')).toBeTruthy(), { timeout: 5_000 })
  expect(screen.queryByText('Action needed')).toBeNull()
})

it('opens the computer from Take Over', async () => {
  labs.setLiveScreen(true)
  await openErrands()
  await act(async () => fireEvent.press(await screen.findByText('Take Over')))
  expect(navigation.getRootState()!.routes.at(-1)!.name).toBe('Computer')
})
