/**
 * Port of UsualUI/Profile/NewBotSheet.swift: makes a Bot. What Grok's Create New Bot asks for, a
 * name and a look, and what it's for if you like. Its model, skills and tools start from Hermes's
 * defaults and are changed in the Hermes app.
 *
 * `NewBotForm` is the form with its buttons, for a dialog the shell draws; `NewBotSheet` is the
 * whole dialog.
 */
import { useId, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { preparePicture } from '@/model/bots/botPictureFile'
import { createBot, longestBotName, type NewBot } from '@/model/bots/editing'
import { useActiveGateway } from '@/model/react'
import { botName, botNameProblem } from '@/model/roster/botName'
import { usePictureDrop } from '@/features/profile/BotEditing'
import { RestoreBotForm, RestoreEntry } from '@/features/profile/RestoreBot'

/** What to say before the new Bot opens, if anything. */
export function newBotNote(bot: NewBot, name: string): string | null {
  const notes: string[] = []
  if (!bot.canReply) notes.push(`${name} is ready, but it can’t reply yet: Hermes found no model it can use. Choose one for it in the Hermes app.`)
  if (bot.nameFailed) notes.push(`${name} is ready, but its name${bot.pictureFailed ? ' and picture' : ''} didn’t save. Set ${bot.pictureFailed ? 'them' : 'it'} again from its profile.`)
  else if (bot.pictureFailed) notes.push(`${name} is ready, but its picture didn’t save. Try again from its profile.`)
  return notes.length ? notes.join('\n\n') : null
}

/**
 * `onDone` gets the new Bot's contact ID to open it, or nothing when cancelled. `onRestoring` is
 * told when a backup picked to restore shows Restore in place of New Bot.
 */
export function NewBotForm({
  onDone,
  showsTitle = true,
  onRestoring
}: {
  onDone: (contactId?: string) => void
  showsTitle?: boolean
  onRestoring?: (restoring: boolean) => void
}) {
  const gateway = useActiveGateway()
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  /** The picture as it will look: the middle square. */
  const [picture, setPicture] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Made, with something to say before it opens. */
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const [backup, setBackup] = useState<File | null>(null)
  const ids = { title: useId(), name: useId(), about: useId(), nameNote: useId() }
  const typed = botName(name)
  const unavailable = gateway ? gateway.botEditingUnavailable : 'You’re not connected to a gateway.'
  // Once Create is pressed the Bot being made is listed, so its own name would read as taken.
  const nameProblem = gateway && !creating && !made ? botNameProblem(typed, gateway.takenBotNames) : null
  const canCreate = !creating && !made && nameProblem === null && unavailable === null && name.trim().length <= longestBotName && gateway !== null
  const use = async (file: Blob) => {
    const square = await preparePicture(file)
    if (!square) return setProblem('That file isn’t a picture Usual Bot can read.')
    setProblem(null)
    setPicture(square)
  }
  const drop = usePictureDrop(!creating && !made, (file) => void use(file))
  const restoring = (file: File | null) => {
    setBackup(file)
    onRestoring?.(file !== null)
  }
  if (backup && gateway) return <RestoreBotForm gateway={gateway} backup={backup} showsTitle={showsTitle} back={() => restoring(null)} onDone={onDone} />
  const choose = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (file) void use(file)
    })
    input.click()
  }
  const submit = async () => {
    if (!canCreate || !gateway) return
    setCreating(true)
    setProblem(null)
    try {
      const bot = await createBot(gateway, typed, about.trim() || null, picture)
      setCreating(false)
      const note = newBotNote(bot, typed.title)
      if (note) setMade({ bot, note })
      else onDone(bot.id)
    } catch (error) {
      setProblem(`The Bot wasn’t made. ${describeError(error)}`)
      setCreating(false)
    }
  }
  const seed = typed.profile || 'new'
  const locked = creating || made !== null
  return (
    <form
      aria-labelledby={showsTitle ? ids.title : undefined}
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (made) onDone(made.bot.id)
        else void submit()
      }}
    >
      {showsTitle && (
        <h2 id={ids.title} className="text-[17px] font-semibold text-ink">
          New Bot
        </h2>
      )}
      <div className="flex flex-col items-center gap-2.5">
        <div {...drop.handlers} className="relative rounded-full" role="img" aria-label={picture ? 'Chosen picture' : 'Bot face'}>
          <AgentAvatar contact={{ id: seed, kind: 'agent', activity: 'idle', details: undefined, tint: undefined }} size={88} picture={picture} showsStatus={false} />
          {drop.isTarget && <span className="absolute inset-0 rounded-full border-2 border-dashed border-ink/40" aria-hidden="true" />}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={choose} disabled={locked}>
            {picture ? 'Change Picture…' : 'Choose Picture…'}
          </Button>
          {picture && (
            <Button type="button" variant="outline" size="sm" className="text-danger" onClick={() => setPicture(null)} disabled={locked}>
              Remove
            </Button>
          )}
        </div>
        <p className="text-center text-[12px] text-secondary-ink">Without a picture it gets one of the app’s faces.</p>
      </div>
      <fieldset disabled={locked} className="m-0 flex flex-col gap-2 border-0 p-0">
        <label htmlFor={ids.name} className="sr-only">
          Name
        </label>
        <Input
          id={ids.name}
          value={name}
          placeholder="Bot name"
          autoFocus
          maxLength={longestBotName + 20}
          aria-invalid={name !== '' && nameProblem !== null}
          aria-describedby={ids.nameNote}
          onChange={(event) => setName(event.target.value)}
        />
        <label htmlFor={ids.about} className="sr-only">
          What it’s for
        </label>
        <Textarea id={ids.about} value={about} rows={2} className="min-h-14" placeholder="What it’s for (optional)" onChange={(event) => setAbout(event.target.value)} />
        <div id={ids.nameNote} className="flex flex-col gap-1.5 text-[12px] text-secondary-ink">
          {name !== '' && nameProblem && <p className="text-danger">{nameProblem}</p>}
          <p>It starts with Hermes’s own model, skills and tools. Change them in the Hermes app.</p>
        </div>
      </fieldset>
      {gateway && !made && <RestoreEntry gateway={gateway} pick={restoring} problem={setProblem} disabled={creating} />}
      {made && <p className="text-[13.5px] whitespace-pre-wrap text-ink">{made.note}</p>}
      {problem && (
        <p className="text-[13px] text-danger" role="alert">
          {problem}
        </p>
      )}
      {unavailable && !made && <p className="text-[13px] text-secondary-ink">{unavailable}</p>}
      <div className="flex items-center justify-end gap-2">
        {creating && (
          <span className="mr-auto text-[12.5px] text-secondary-ink" role="status">
            Creating…
          </span>
        )}
        {!made && (
          <Button type="button" variant="outline" size="sm" onClick={() => onDone()} disabled={creating}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={made ? false : !canCreate}>
          {made ? 'Open Chat' : 'Create'}
        </Button>
      </div>
    </form>
  )
}

/** New Bot as a whole dialog: drop it into the shell's `NewBotDialog`. */
export function NewBotSheet({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  const [restoring, setRestoring] = useState(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setRestoring(false)
        onOpenChange(next)
      }}
    >
      <DialogContent className="rounded-card bg-floating shadow-float sm:max-w-[420px]" onInteractOutside={(event) => event.preventDefault()}>
        <DialogTitle className="text-[17px]">{restoring ? 'Restore Bot' : 'New Bot'}</DialogTitle>
        <DialogDescription className="sr-only">{restoring ? 'A backup becomes a new Bot.' : 'A name and a look, and what it’s for if you like.'}</DialogDescription>
        {open && (
          <NewBotForm
            showsTitle={false}
            onRestoring={setRestoring}
            onDone={(contactId) => {
              setRestoring(false)
              onOpenChange(false)
              if (contactId) onCreated?.(contactId)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
