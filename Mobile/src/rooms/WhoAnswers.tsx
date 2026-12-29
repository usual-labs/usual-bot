/** Who answers a room message that names nobody, and the lead when a lead does. */
import type { RoomRouting } from '@/model/rooms/roomSettings'
import { type LeadChoice, resolvedLead, routingExplanation, routingTitle } from '@/model/rooms/whoAnswers'
import { Group, Note, Picker } from '../kit/rows'

export function WhoAnswers({ modes, members, routing, setRouting, lead, setLead, disabled = false }: { modes: readonly RoomRouting[]; members: readonly LeadChoice[]; routing: RoomRouting; setRouting: (routing: RoomRouting) => void; lead: string | null; setLead: (lead: string) => void; disabled?: boolean }) {
  return (
    <Group footer={routingExplanation(routing)}>
      <Picker label="Who answers" value={routing} options={modes.map((mode) => ({ value: mode, label: routingTitle(mode) }))} onChange={setRouting} disabled={disabled} />
      {routing === 'lead' && (members.length ? <Picker label="Lead" value={resolvedLead(lead, members)} options={members.map(({ id, name }) => ({ value: id, label: name }))} onChange={setLead} disabled={disabled} /> : <Note>Pick the Bots first, then the one that leads.</Note>)}
    </Group>
  )
}
