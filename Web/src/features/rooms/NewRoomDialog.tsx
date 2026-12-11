/**
 * Port of UsualUI/Room/NewRoomSheet.swift: starts a room, with the Bots in it and a name, which
 * defaults to theirs. The gateway seats two to six Bots. The shell keeps it mounted and opens it
 * from + › New Room…, ⌘K and its key; `onCreated` opens the new room (its contact ID, `room:<id>`).
 */
import { Check, Circle } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Input } from '@/components/ui/input'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { WhoAnswersSection } from '@/features/rooms/WhoAnswers'
import { describeError } from '@/gateway/errors'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway } from '@/model/react'
import { createRoom, newRoomRouting, roomEditingUnavailable } from '@/model/rooms/roomEditing'
import type { RoomRouting } from '@/model/rooms/roomSettings'
import { type LeadChoice, resolvedLead } from '@/model/rooms/whoAnswers'
import { cn } from '@/lib/utils'
// Rename Room… and Delete Room… in the sidebar's menu come with rooms.
import '@/features/rooms/RoomEditing'

/** How many Bots a room seats. */
export const seats = { lowest: 2, most: 6 }

/** A name made from the Bots, as "Forge, Atlas & Scribe". */
export function suggestedName(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

/** Why Create is off while too few Bots are picked. */
export function seatsNote(picked: number, available: number): string | null {
  if (available === 0) return 'A room needs at least two Bots, and this gateway has none yet.'
  if (available < seats.lowest) return 'A room needs at least two Bots, and this gateway has one. Make another with New Bot first.'
  if (picked === 0) return 'Pick two to six Bots.'
  if (picked === 1) return 'Pick one more Bot.'
  return null
}

export function NewRoomDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  const gateway = useActiveGateway()
  if (!props.open || !gateway) return null
  // A fresh form each time it opens.
  return <NewRoomSheet gateway={gateway} close={() => props.onOpenChange(false)} created={(id) => props.onCreated?.(id)} />
}

function NewRoomSheet({ gateway, close, created }: { gateway: GatewayModel; close: () => void; created: (contactId: string) => void }) {
  const agents = gateway.contacts.filter((contact) => contact.kind === 'agent').sort(rosterOrder)
  const [name, setName] = useState('')
  /** Picked Bots, in the order you picked them; the room lists them that way. */
  const [picked, setPicked] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** What the gateway takes; the choice shows once it has answered. */
  const [modes, setModes] = useState<RoomRouting[]>([])
  // Everyone, as in the official app.
  const [routing, setRouting] = useState<RoomRouting>('everyone')
  const [lead, setLead] = useState<string | null>(null)
  const nameId = useId()

  useEffect(() => {
    let current = true
    void newRoomRouting(gateway).then((found) => current && setModes(found))
    return () => {
      current = false
    }
  }, [gateway])

  const pickedAgents = picked.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const suggestion = suggestedName(pickedAgents.map((agent) => agent.name))
  const leadChoices: LeadChoice[] = pickedAgents.map((agent) => ({ id: agent.id, name: agent.name }))
  const unavailable = roomEditingUnavailable(gateway)
  const canCreate = !creating && unavailable === null && picked.length >= seats.lowest && picked.length <= seats.most
  const note = seatsNote(picked.length, agents.length)

  const toggle = (agent: Contact) => setPicked((current) => (current.includes(agent.id) ? current.filter((id) => id !== agent.id) : [...current, agent.id]))

  const submit = async () => {
    if (!canCreate) return
    const leadId = resolvedLead(lead, leadChoices)
    const leader = routing === 'lead' ? (pickedAgents.find((agent) => agent.id === leadId) ?? null) : null
    setCreating(true)
    setProblem(null)
    try {
      // Left blank, the room takes its Bots' names.
      const id = await createRoom(gateway, name.trim() || suggestion, pickedAgents, routing, leader)
      created(id)
      close()
    } catch (error) {
      setProblem(`The room wasn’t made. ${describeError(error)}`)
      setCreating(false)
    }
  }

  return (
    <SheetForm title="New Room" cancel={close} action={{ title: 'Create', enabled: canCreate, perform: () => void submit() }} busy={creating ? 'Creating…' : null}>
      <SheetSection>
        <label htmlFor={nameId} className="sr-only">
          Name
        </label>
        <Input id={nameId} value={name} autoFocus placeholder={suggestion || 'Room name'} onChange={(event) => setName(event.target.value)} />
      </SheetSection>
      <SheetSection
        title={<span id={`${nameId}-bots`}>Bots</span>}
        footer={
          <div className="flex flex-col gap-1">
            {note && <p className="text-ink">{note}</p>}
            {/* With a choice of who answers, its own section says this. */}
            {modes.length === 0 && <p>A message without an @mention goes to all of them.</p>}
          </div>
        }
      >
        <ul aria-labelledby={`${nameId}-bots`} className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {agents.map((agent) => {
            const isPicked = picked.includes(agent.id)
            const full = !isPicked && picked.length >= seats.most
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isPicked}
                  disabled={full}
                  onClick={() => toggle(agent)}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left outline-none focus-visible:bg-selection disabled:cursor-default disabled:opacity-50"
                >
                  <AgentAvatar contact={{ ...agent, activity: 'idle' }} size={28} />
                  <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{agent.name}</span>
                  {isPicked ? (
                    <span className="grid size-[18px] place-items-center rounded-full bg-ink text-window" aria-hidden="true">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  ) : (
                    <Circle className={cn('size-[18px] text-secondary-ink')} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </SheetSection>
      {modes.length > 0 && <WhoAnswersSection modes={modes} members={leadChoices} routing={routing} setRouting={setRouting} lead={lead} setLead={setLead} />}
      {unavailable && <p className="text-[13px] text-ink">{unavailable}</p>}
      {problem && (
        <p className="text-[13px] text-danger" role="alert">
          {problem}
        </p>
      )}
    </SheetForm>
  )
}
