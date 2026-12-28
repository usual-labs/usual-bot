import '../src/phone/globals'
import { fileProblem } from '../src/files/source'
import { alarmTime } from '../src/profile/PhoneAlarms'

it('says when an alarm rings', () => {
  const now = new Date(2026, 11, 28, 9, 0)
  const at = (alarm: object) => alarmTime({ id: 'a', label: 'Gym', kind: 'alarm', state: 'scheduled', ...alarm }, now).replaceAll('\u202f', ' ')
  expect(at({ rings_at: new Date(2026, 11, 28, 18, 30).toISOString() })).toBe('6:30 PM')
  expect(at({ rings_at: new Date(2026, 11, 29, 7, 0).toISOString() })).toBe('Tue, Dec 29, 7:00 AM')
  expect(at({ time: '07:30', weekdays: ['monday', 'friday'] })).toBe('7:30 AM on Monday and Friday')
})

it('says a file is gone in words, whatever got it', () => {
  for (const words of ['The gateway answered 404.', 'Unable to download a file: response\'s status was 404', 'HTTP 404']) expect(fileProblem(new Error(words))).toBe('The file isn’t on the gateway anymore, or this Bot can’t see it.')
  expect(fileProblem(new Error('The network connection was lost.'))).toBe('The network connection was lost.')
})
