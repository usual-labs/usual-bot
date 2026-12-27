import { File, Paths } from 'expo-file-system'
import { rehearse } from '../src/moving/rehearse'
import { KeptText } from '../src/phone/keptText'

const { files, keychain } = (globalThis as unknown as { phoneKeeps: { files: Map<string, string>; keychain: Map<string, string> } }).phoneKeeps

test('the move from today’s app brings everything, however it’s stopped', async () => {
  const outcomes = await rehearse(() => {})
  expect(outcomes.filter(({ passed }) => !passed)).toEqual([])
  expect(outcomes).toHaveLength(6)
  // It leaves nothing behind.
  expect([...keychain.keys(), ...files.keys()]).toEqual([])
})

describe('kept text', () => {
  test('survives being stopped between the new version and the old one going', async () => {
    const kept = new KeptText('kept.json')
    kept.setItem('draft', 'Not finished')
    await kept.saved()
    expect(JSON.parse(files.get('documents/kept.json')!)).toEqual({ draft: 'Not finished' })
    // As iOS leaves it: the old one gone, the new one not yet in its place.
    await new File(Paths.document, 'kept.json').move(new File(Paths.document, 'kept.json.new'))
    expect(new KeptText('kept.json').getItem('draft')).toBe('Not finished')
  })

  test('a half-written new version doesn’t replace a whole one', async () => {
    const kept = new KeptText('half.json')
    kept.setItem('draft', 'Whole')
    await kept.saved()
    files.set('documents/half.json.new', '{"draft":"Ha')
    expect(new KeptText('half.json').getItem('draft')).toBe('Whole')
  })
})
