/** Starts a room: two to six Bots, a name, which defaults to theirs, and who answers. */
import { useEffect, useState } from 'react'
import { seats, seatsNote, suggestedName } from '@/features/rooms/NewRoomDialog'
import { describeError } from '@/gateway/errors'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { createRoom, newRoomRouting, roomEditingUnavailable } from '@/model/rooms/roomEditing'
import type { RoomRouting } from '@/model/rooms/roomSettings'
import { resolvedLead } from '@/model/rooms/whoAnswers'
import { stopwatch, watch } from '@/model/watch/watch'
import { BotAvatar } from '../kit/Avatar'
import { Form } from '../kit/Form'
import { openSheet } from '../kit/pages'
import { Foot, Group, Row, TextRow } from '../kit/rows'
import { openChat } from '../navigation'
import { WhoAnswers } from './WhoAnswers'

export function openNewRoom(gateway: GatewayModel) {
  openSheet({ title: 'New Room', name: 'new_room', render: (close) => <NewRoom gateway={gateway} close={close} /> })
}

function NewRoom({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort(rosterOrder)
  const [name, setName] = useState('')
  /** In the order you picked them: the room lists them that way. */
  const [picked, setPicked] = useState<string[]>([])
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** What the gateway takes; the choice shows once it has answered. */
  const [modes, setModes] = useState<RoomRouting[]>([])
  const [routing, setRouting] = useState<RoomRouting>('everyone')
  const [lead, setLead] = useState<string | null>(null)
  useEffect(() => {
    let isHere = true
    void newRoomRouting(gateway).then((found) => isHere && setModes(found))
    return () => {
      isHere = false
    }
  }, [gateway])

  const members = picked.flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  const suggestion = suggestedName(members.map((bot) => bot.name))
  const reason = roomEditingUnavailable(gateway)
  const note = seatsNote(picked.length, bots.length)
  const toggle = ({ id }: Contact) => setPicked(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id])
  const make = async () => {
    const ms = stopwatch()
    const leader = routing === 'lead' ? (members.find((bot) => bot.id === resolvedLead(lead, members)) ?? null) : null
    setBusy(true)
    setProblem(null)
    try {
      const called = name.trim() || suggestion
      const id = await createRoom(gateway, called, members, routing, leader)
      watch('room.made', { ms: ms(), bots: members.length, routing })
      close()
      openChat(id, called)
    } catch (error) {
      setProblem(`The room wasn’t made. ${describeError(error)}`)
      setBusy(false)
    }
  }
  return (
    <Form action={{ title: 'Create', isEnabled: reason === null && picked.length >= seats.lowest && picked.length <= seats.most, run: () => void make() }} isBusy={isBusy} problem={problem}>
      <Group>
        <TextRow label="Name" isHidden value={name} onChangeText={setName} placeholder={suggestion || 'Room name'} autoCapitalize="sentences" />
      </Group>
      <Group title="Bots" footer={[note, modes.length === 0 && 'A message without an @mention goes to all of them.'].filter(Boolean).join('\n')}>
        {bots.map((bot) => (
          <Row key={bot.id} label={bot.name} leading={<BotAvatar contact={{ ...bot, activity: 'idle' }} size={34} />} isOn={picked.includes(bot.id)} disabled={!picked.includes(bot.id) && picked.length >= seats.most} onPress={() => toggle(bot)} />
        ))}
      </Group>
      {modes.length > 0 && <WhoAnswers modes={modes} members={members} routing={routing} setRouting={setRouting} lead={lead} setLead={setLead} />}
      {reason && <Foot>{reason}</Foot>}
    </Form>
  )
}
