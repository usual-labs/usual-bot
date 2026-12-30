/** Getting versions before everyone else: the switch, and what our server is told (`src/betas.ts`). */
import '../src/phone/globals'
import { getsBetas, sayBetas, setGetsBetas } from '../src/betas'

const mockSaid: Record<string, string> = {}
let mockProblem: Error | null = null
jest.mock('expo-updates', () => ({
  setExtraParamAsync: async (name: string, value: string | null) => {
    if (mockProblem) throw mockProblem
    if (value === null) delete mockSaid[name]
    else mockSaid[name] = value
  }
}))

it('is off until turned on, and says so with each check until it’s off again', async () => {
  expect(getsBetas()).toBe(false)
  await sayBetas()
  expect(mockSaid).toEqual({})
  setGetsBetas(true)
  await sayBetas()
  expect(mockSaid).toEqual({ channel: 'beta' })
  setGetsBetas(false)
  await sayBetas()
  expect(mockSaid).toEqual({})
})

it('doesn’t keep updates away when Expo can’t keep the word', async () => {
  mockProblem = new Error('full')
  await expect(sayBetas()).resolves.toBeUndefined()
})
