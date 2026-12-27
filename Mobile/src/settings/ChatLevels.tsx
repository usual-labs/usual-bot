/** Every Bot's and room's notification level in one list, with a way out of a mute. The same ones as on their own pages. */
import { useState } from 'react'
import { describeError } from '@/gateway/errors'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { alertLevels, alertsSummary, isMuted, levelExplanation, levelTitle } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { RowButton } from '../kit/more'
import { Foot, Group, Picker, Row } from '../kit/rows'
import { alertsLocked } from '../profile/AlertsSection'
import { useNow } from '../profile/useBot'

export function ChatLevels({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const rules = useModel(alertsOf(gateway))
  const [problem, setProblem] = useState<string | null>(null)
  const now = useNow(60_000)
  const contacts = [...gateway.contacts].sort(rosterOrder)
  const locked = alertsLocked(gateway, rules)
  const save = async (what: string, change: Promise<void>) => {
    setProblem(null)
    try {
      await change
      watch('alerts.changed', { what })
    } catch (error) {
      setProblem(`Couldn’t change notifications. ${describeError(error)}`)
    }
  }
  const row = (contact: Contact) => {
    const alerts = rules.alerts(contact.id)
    if (isMuted(alerts, now)) return <Row key={contact.id} label={contact.name} detail={alertsSummary(alerts, now)} trailing={<RowButton title="Unmute" label={`Unmute ${contact.name}`} disabled={locked !== null} onPress={() => void save('unmute', rules.mute(contact.id, null))} />} />
    return <Picker key={contact.id} label={contact.name} value={alerts.level} disabled={locked !== null} options={alertLevels.map((value) => ({ value, label: levelTitle(value) }))} onChange={(level) => void save('level', rules.setLevel(contact.id, level))} />
  }
  const rooms = contacts.filter((contact) => contact.kind === 'room')
  const words = (
    <>
      {problem && <Foot tone="danger">{problem}</Foot>}
      <Foot>
        {levelExplanation('needs_you')} {locked ?? rules.hereOnly(gateway.plugin) ?? 'The same on all your devices.'}
      </Foot>
    </>
  )
  return (
    <>
      <Group title="Bots" footer={rooms.length === 0 ? words : undefined}>
        {contacts.filter((contact) => contact.kind === 'agent').map(row)}
      </Group>
      {rooms.length > 0 && (
        <Group title="Rooms" footer={words}>
          {rooms.map(row)}
        </Group>
      )}
    </>
  )
}
