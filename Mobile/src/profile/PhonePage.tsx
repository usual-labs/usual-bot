/** What one Bot may use on this iPhone. Turning one on asks first: what it reads leaves the phone. */
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { confirm } from '../kit/dialogs'
import { Group, Note, PageScroll, Toggle } from '../kit/rows'
import { type Choices, phoneAccess } from '../phone/access'
import { PhoneAlarms } from './PhoneAlarms'
import { useBot } from './useBot'

const readsNote = 'What the Bot reads goes into the chat and to its model provider.'

const sections: Array<{ title: string; footer?: string; items: Array<{ key: Exclude<keyof Choices, 'calendars'>; label: string; detail?: string; ask: (name: string) => string; note: string }> }> = [
  {
    title: 'Calendar',
    items: [
      { key: 'readsCalendar', label: 'Read Events', ask: (name) => `Let ${name} read your calendars?`, note: readsNote },
      { key: 'addsEvents', label: 'Add Events', ask: (name) => `Let ${name} add events to your calendars?`, note: 'It adds them without asking you each time.' }
    ]
  },
  {
    title: 'Reminders',
    items: [
      { key: 'readsReminders', label: 'Read Reminders', ask: (name) => `Let ${name} read your reminders?`, note: readsNote },
      { key: 'changesReminders', label: 'Add and Complete', ask: (name) => `Let ${name} add and complete reminders?`, note: 'It changes them without asking you each time.' }
    ]
  },
  { title: 'Contacts', items: [{ key: 'contacts', label: 'Look Up Contacts', ask: (name) => `Let ${name} look up your contacts?`, note: readsNote }] },
  { title: 'Location', footer: readsNote, items: [{ key: 'location', label: 'Current Location', detail: 'While Usual Bot is open', ask: (name) => `Let ${name} see where you are?`, note: readsNote }] },
  {
    title: 'Health',
    footer: 'iOS asks which categories next, and later in Settings › Privacy & Security › Health. One you leave out looks to the Bot as though nothing was measured. Health can’t be read while the iPhone is locked.',
    items: [
      { key: 'readsHealth', label: 'Read Health Data', detail: 'Activity, workouts, sleep, heart and more', ask: (name) => `Let ${name} read your health data?`, note: readsNote },
      { key: 'logsHealth', label: 'Log Health Data', detail: 'Water, food, weight and mindful minutes', ask: (name) => `Let ${name} add to your health data?`, note: 'It adds what you tell it without asking you each time. It can’t change or delete what’s there.' }
    ]
  },
  {
    title: 'Alarms',
    footer: 'They ring in Silent mode and Focus too. A Bot sees only the ones it set, not the Clock app’s.',
    items: [{ key: 'alarms', label: 'Set Alarms and Timers', ask: (name) => `Let ${name} set alarms and timers?`, note: 'It sets them without asking you each time.' }]
  }
]

/** Whether the chat you have with it knows of the phone yet. */
const chatNotes = {
  telling: (name: string) => `Telling ${name}’s chat what it can use here…`,
  told: (name: string) => `${name} can use it from your next message. That reply costs more, since the whole conversation is sent again.`,
  later: (name: string) => `${name}’s chat couldn’t take this in. It can use it in a new chat.`
}

/** "Off", or how many of these it has. */
export function phoneSummary(choices: Choices | undefined): string {
  const on = sections.filter((section) => section.items.some((item) => choices?.[item.key])).length
  return on === 0 ? 'Off' : `${on} on`
}

export function PhonePage({ gateway, id }: { gateway: GatewayModel; id: string }) {
  const contact = useBot(gateway, id)
  const access = useModel(phoneAccess)
  if (!contact) return <PageScroll />
  const profile = profileOf(contact)
  const choices = access.choices[profile]
  const told = access.chats[profile]
  const change = async (item: (typeof sections)[number]['items'][number], isOn: boolean) => {
    if (isOn && !(await confirm({ title: item.ask(contact.name), message: item.note, action: 'Allow' }))) return
    await phoneAccess.set(profile, item.key, isOn)
  }
  return (
    <PageScroll>
      {access.phase === 'missing' && (
        <Group>
          <Note tone="needsYou">Needs Hermes 0.23.6 or later, with its Hermes Mobile plugin on.</Note>
        </Group>
      )}
      {access.problem && (
        <Group>
          <Note tone="danger">{access.problem}</Note>
        </Group>
      )}
      {told && (
        <Group>
          <Note>{chatNotes[told](contact.name)}</Note>
        </Group>
      )}
      {sections.map(({ title, footer, items }) => (
        <Group key={title} title={title} footer={title === 'Calendar' && choices?.calendars ? 'Only the calendars you chose before. Turn these off and on again to share them all.' : footer}>
          {items.map((item) => (
            <Toggle key={item.key} label={item.label} detail={item.detail} isOn={choices?.[item.key] === true} disabled={access.saving.has(profile)} onChange={(isOn) => void change(item, isOn)} />
          ))}
        </Group>
      ))}
      <PhoneAlarms profile={profile} />
    </PageScroll>
  )
}
