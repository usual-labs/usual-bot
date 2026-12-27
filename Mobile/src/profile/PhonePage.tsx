/** What one Bot may use on this iPhone. Turning one on asks first: what it reads leaves the phone. */
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { confirm } from '../kit/dialogs'
import { Group, Note, PageScroll, Toggle } from '../kit/rows'
import { type Choices, phoneAccess } from '../phone/access'
import { useBot } from './useBot'

const readsNote = 'What the Bot reads goes into the chat and to its model provider.'

const sections: Array<{ title: string; footer?: string; items: Array<{ key: keyof Choices; label: string; detail?: string; ask: (name: string) => string; note: string }> }> = [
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
  { title: 'Location', footer: readsNote, items: [{ key: 'location', label: 'Current Location', detail: 'While Usual Bot is open', ask: (name) => `Let ${name} see where you are?`, note: readsNote }] }
]

/** "Off", or how many of the four it has. */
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
      {sections.map(({ title, footer, items }) => (
        <Group key={title} title={title} footer={footer}>
          {items.map((item) => (
            <Toggle key={item.key} label={item.label} detail={item.detail} isOn={choices?.[item.key] === true} disabled={access.saving.has(profile)} onChange={(isOn) => void change(item, isOn)} />
          ))}
        </Group>
      ))}
    </PageScroll>
  )
}
