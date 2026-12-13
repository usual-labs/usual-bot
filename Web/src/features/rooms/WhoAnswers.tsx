/**
 * Port of UsualUI/Room/WhoAnswers.swift's views (`WhoAnswersSection`, `RoomSettingsSheet`): the
 * form section that chooses who answers a room message that names nobody, and the sheet that
 * changes it with the room's purpose and notes. Hermes saves the four together.
 */
import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { describeError } from '@/gateway/errors'
import { type RoomRouting, roomSettings, type RoomSettings, sameSettings, settingsProblem } from '@/model/rooms/roomSettings'
import { type LeadChoice, resolvedLead, routingExplanation, routingTitle } from '@/model/rooms/whoAnswers'

/** Who answers, and the lead when a lead does. `modes` are the choices the gateway takes. */
export function WhoAnswersSection({
  modes,
  members,
  routing,
  setRouting,
  lead,
  setLead
}: {
  modes: readonly RoomRouting[]
  members: readonly LeadChoice[]
  routing: RoomRouting
  setRouting: (routing: RoomRouting) => void
  lead: string | null
  setLead: (lead: string) => void
}) {
  const ids = { routing: useId(), lead: useId() }
  const shownLead = resolvedLead(lead, members)
  return (
    <SheetSection footer={routingExplanation(routing)}>
      <Row id={ids.routing} label="Who answers">
        <Select value={routing} onValueChange={(value) => setRouting(value as RoomRouting)}>
          <SelectTrigger id={ids.routing} size="sm" className="min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-floating shadow-float">
            {modes.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {routingTitle(mode)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      {routing === 'lead' &&
        (members.length === 0 ? (
          <p className="text-[13px] text-secondary-ink">Pick the Bots first, then the one that leads.</p>
        ) : (
          <Row id={ids.lead} label="Lead">
            <Select value={shownLead ?? undefined} onValueChange={setLead}>
              <SelectTrigger id={ids.lead} size="sm" className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-floating shadow-float">
                {members.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
        ))}
    </SheetSection>
  )
}

function Row({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <label htmlFor={id} className="text-[14px] text-ink">
        {label}
      </label>
      {children}
    </div>
  )
}

/** Changes who answers in a room, its purpose and its notes. */
export function RoomSettingsSheet({
  current,
  modes,
  members,
  unavailable,
  save,
  close
}: {
  current: RoomSettings
  /** Empty where the gateway's rooms have a purpose and notes but no routing. */
  modes: readonly RoomRouting[]
  members: readonly LeadChoice[]
  /** Why nothing can be saved right now, such as being offline. */
  unavailable: string | null
  save: (settings: RoomSettings) => Promise<void>
  close: () => void
}) {
  const [draft, setDraft] = useState(current)
  const [lead, setLead] = useState(current.leadId)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const ids = { purpose: useId(), notes: useId() }

  // The draft as it would be saved.
  const changed = roomSettings({ purpose: draft.purpose.trim(), notes: draft.notes.trim(), routing: draft.routing, leadId: resolvedLead(lead, members) })
  const shownProblem = problem ?? settingsProblem(changed)
  const canSave = !saving && unavailable === null && !sameSettings(changed, current) && settingsProblem(changed) === null

  const submit = async () => {
    if (!canSave) return
    setSaving(true)
    setProblem(null)
    try {
      await save(changed)
      close()
    } catch (error) {
      setProblem(`The room’s settings weren’t saved. ${describeError(error)}`)
      setSaving(false)
    }
  }

  return (
    <SheetForm title="Room Settings" cancel={close} action={{ title: 'Save', enabled: canSave, perform: () => void submit() }} busy={saving ? 'Saving…' : null}>
      {unavailable && <p className="text-[13px] text-ink">{unavailable}</p>}
      <fieldset disabled={unavailable !== null} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
        {modes.length > 0 && (
          <WhoAnswersSection
            modes={modes}
            members={members}
            routing={draft.routing}
            setRouting={(routing) => setDraft({ ...draft, routing })}
            lead={lead}
            setLead={setLead}
          />
        )}
        <SheetSection title={<label htmlFor={ids.purpose}>Purpose</label>}>
          <Input id={ids.purpose} value={draft.purpose} placeholder="What this room is for, in one line" onChange={(event) => setDraft({ ...draft, purpose: event.target.value })} />
        </SheetSection>
        <SheetSection
          title={<label htmlFor={ids.notes}>Notes</label>}
          footer="Facts every Bot should keep in mind. Each Bot gets the purpose and the notes with every message, starting with the next one."
        >
          <Textarea id={ids.notes} value={draft.notes} rows={4} className="min-h-24 text-[14px]" onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
        </SheetSection>
      </fieldset>
      {shownProblem && (
        <p className="text-[13px] text-danger" role="alert">
          {shownProblem}
        </p>
      )}
    </SheetForm>
  )
}
