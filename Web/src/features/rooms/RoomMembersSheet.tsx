/**
 * Port of UsualUI/Room/RoomMembersSheet.swift: changes which of this gateway's Bots are in a room.
 * The room keeps its name, messages and files; a Bot that joins reads the recent conversation on
 * its first turn. As when making one, a room seats two to six Bots, and members not listed here
 * (`others`) stay and count toward that.
 */
import { Check, Circle } from 'lucide-react'
import { useId, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { memberColorClass, memberColor, memberColorStyle } from '@/features/rooms/memberColor'
import { seats } from '@/features/rooms/NewRoomDialog'
import { describeError } from '@/gateway/errors'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'

/** Why Save is off for the number of Bots seated. */
export function membersNote(seated: number): string | null {
  if (seated < seats.lowest) return 'A room needs at least two Bots.'
  if (seated === seats.most) return 'A room seats up to six Bots.'
  return null
}

export function RoomMembersSheet({
  agents,
  current,
  others,
  lead,
  locked,
  save,
  close
}: {
  /** The Bots on this gateway the gateway would seat, hidden ones included, and the members. */
  agents: Contact[]
  /** The room's Bots on this gateway now, by contact ID. */
  current: string[]
  /** Members not listed, which this sheet keeps: on other gateways, or Bots gone from this browser's list. */
  others: number
  /** The lead, which can't leave while it leads. */
  lead: string | null
  /** Why nothing can change right now, such as a reply running; shown, with Save off. */
  locked: string | null
  save: (agents: Contact[]) => Promise<void>
  close: () => void
}) {
  const id = useId()
  const [picked, setPicked] = useState<string[]>(current)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const seated = picked.length + others
  const changed = picked.length !== current.length || picked.some((item) => !current.includes(item))
  const canSave = !saving && locked === null && seated >= seats.lowest && seated <= seats.most && changed
  const note = membersNote(seated)

  const toggle = (agent: Contact) => setPicked((now) => (now.includes(agent.id) ? now.filter((item) => item !== agent.id) : [...now, agent.id]))

  const submit = () => {
    if (!canSave) return
    const chosen = picked.flatMap((item) => agents.find((agent) => agent.id === item) ?? [])
    setSaving(true)
    setProblem(null)
    save(chosen).then(close, (error: unknown) => {
      setProblem(`The members weren’t changed. ${describeError(error)}`)
      setSaving(false)
    })
  }

  return (
    <SheetForm title="Change Members" description="Choose which Bots are in this room." cancel={close} action={{ title: 'Save', enabled: canSave, perform: submit }} busy={saving ? 'Saving…' : null}>
      <SheetSection
        title={<span id={`${id}-bots`}>Bots</span>}
        footer={
          <div className="flex flex-col gap-1">
            {note && <p className="text-ink">{note}</p>}
            {others > 0 && <p>{others === 1 ? '1 member not listed here stays in the room.' : `${others} members not listed here stay in the room.`}</p>}
            {lead !== null && <p>The lead stays while it leads. To remove it, choose another lead in Room Settings first.</p>}
            <p>Messages stay. A Bot that joins reads the recent conversation when it first answers.</p>
          </div>
        }
      >
        <ul aria-labelledby={`${id}-bots`} className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {agents.map((agent) => {
            const isPicked = picked.includes(agent.id)
            const isLead = agent.id === lead
            const disabled = isPicked ? isLead : seated >= seats.most
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isPicked}
                  disabled={disabled}
                  onClick={() => toggle(agent)}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left outline-none focus-visible:bg-selection disabled:cursor-default disabled:opacity-50"
                >
                  <AgentAvatar contact={{ ...agent, activity: 'idle' }} size={28} />
                  <span className={cn('min-w-0 truncate text-[14px]', memberColorClass)} style={memberColorStyle(memberColor(agent))}>
                    {agent.name}
                  </span>
                  {isLead && <span className="shrink-0 rounded-full bg-bubble px-1.5 py-0.5 text-[11px] font-medium text-secondary-ink">Lead</span>}
                  <span className="flex-1" />
                  {isPicked ? (
                    <span className="grid size-[18px] place-items-center rounded-full bg-ink text-window" aria-hidden="true">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  ) : (
                    <Circle className="size-[18px] text-secondary-ink" strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </SheetSection>
      {(problem ?? locked) && (
        <p className={cn('text-[13px]', problem ? 'text-danger' : 'text-ink')} role={problem ? 'alert' : undefined}>
          {problem ?? locked}
        </p>
      )}
    </SheetForm>
  )
}
