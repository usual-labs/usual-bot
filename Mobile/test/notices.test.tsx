import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { askHermesRequests } from '@/features/askHermes/askHermes'
import { startDemo } from '../src/brain'
import { Line, TheBot } from '../src/chat/Lines'

const app = startDemo()
afterAll(() => app.stop())

it('shows a long notice as one line, with the rest and a way to fix it behind Show More', async () => {
  const text = '✓ Plugins updated automatically: google (b39209a8 → 4ddf7c2c), qqbot (a2cd37a6 → 29d4315d). Turn this off with `hermes plugins auto-update off`.'
  await render(
    <TheBot.Provider value={app.active!.contact('forge')!}>
      <Line content={{ kind: 'notice', text }} />
    </TheBot.Provider>
  )
  expect(screen.queryByText('google')).toBeNull()
  await fireEvent.press(screen.getByLabelText('✓ 2 plugins updated, Show More'))
  expect(screen.getByText('google')).toBeTruthy()
  expect(screen.getByText('a2cd37a6 → 29d4315d')).toBeTruthy()
  await fireEvent.press(screen.getByText('Ask Main Bot to Turn This Off'))
  expect(askHermesRequests.shown?.message).toContain('hermes plugins auto-update off')
  expect(askHermesRequests.shown?.message).toContain('Hermes profile `forge`')
  askHermesRequests.close()
})
