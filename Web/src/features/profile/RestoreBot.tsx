/**
 * Port of UsualUI/Profile/RestoreBotForm.swift and NewBotSheet.swift's Restore section: a backup
 * becomes a new Bot, under a name no Bot has. Nothing that's there changes, so one sentence says so
 * in place of a separate confirmation.
 */
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { botBackups, restoreBot } from '@/model/bots/backups'
import { backupFileTypes, largestBackup, restoreNameProblem, suggestedBackupName } from '@/model/bots/botBackups'
import { longestBotName, type NewBot } from '@/model/bots/editing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { newBotNote } from '@/features/profile/NewBot'

/** New Bot's way to Restore, where the gateway can. `pick` gets the chosen file, `problem` what's wrong with it. */
export function RestoreEntry({ gateway, pick, problem, disabled = false }: { gateway: GatewayModel; pick: (file: File) => void; problem: (words: string | null) => void; disabled?: boolean }) {
  const backups = useModel(botBackups(gateway))
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void backups.check()
  }, [backups, online])
  if (!backups.support.canRestore) return null
  const choose = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = backupFileTypes
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      if (file.size > largestBackup) return problem('That backup is over 100 MB, more than Hermes takes at once.')
      problem(null)
      pick(file)
    })
    input.click()
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" size="sm" onClick={choose} disabled={disabled}>
        Restore from a Backup…
      </Button>
      <p className="text-[12px] text-secondary-ink">Makes a new Bot from a file saved with Back Up.</p>
    </div>
  )
}

export function restoredNote(name: string) {
  return `${name} is restored. Backups leave out keys, so add any it needs in Hermes.`
}

/** `back` returns to New Bot; `onDone` gets the new Bot's contact ID to open it, or nothing when cancelled. */
export function RestoreBotForm({
  gateway,
  backup,
  showsTitle,
  back,
  onDone
}: {
  gateway: GatewayModel
  backup: File
  showsTitle: boolean
  back: () => void
  onDone: (contactId?: string) => void
}) {
  const [name, setName] = useState(() => suggestedBackupName(backup.name, gateway.takenBotNames))
  const [restoring, setRestoring] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const ids = { title: useId(), name: useId(), nameNote: useId() }
  const unavailable = gateway.botEditingUnavailable
  // Once Restore is pressed the Bot being made is listed, so its own name would read as taken.
  const nameProblem = !restoring && !made ? restoreNameProblem(name, gateway.takenBotNames) : null
  const canRestore = !restoring && !made && nameProblem === null && unavailable === null && name.trim().length <= longestBotName
  const restore = async () => {
    if (!canRestore) return
    setRestoring(true)
    setProblem(null)
    try {
      const bot = await restoreBot(gateway, backup, name)
      const title = name.trim()
      // Always a word before its chat opens: a backup holds no keys.
      setMade({ bot, note: newBotNote(bot, title) ?? restoredNote(title) })
    } catch (error) {
      setProblem(`The Bot wasn’t restored. ${describeError(error)}`)
    }
    setRestoring(false)
  }
  return (
    <form
      aria-labelledby={showsTitle ? ids.title : undefined}
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (made) onDone(made.bot.id)
        else void restore()
      }}
    >
      {showsTitle && (
        <h2 id={ids.title} className="text-[17px] font-semibold text-ink">
          Restore Bot
        </h2>
      )}
      <fieldset disabled={restoring || made !== null} className="m-0 flex flex-col gap-2 border-0 p-0">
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
        <div id={ids.nameNote} className="flex flex-col gap-1.5 text-[12px] text-secondary-ink">
          {name !== '' && nameProblem && <p className="text-danger">{nameProblem}</p>}
          <p className="break-words">“{backup.name}” becomes a new Bot. No Bot that’s here changes.</p>
        </div>
      </fieldset>
      {made && (
        <p className="text-[13.5px] whitespace-pre-wrap text-ink" role="status">
          {made.note}
        </p>
      )}
      {problem && (
        <p className="text-[13px] text-danger" role="alert">
          {problem}
        </p>
      )}
      {unavailable && !made && <p className="text-[13px] text-secondary-ink">{unavailable}</p>}
      <div className="flex items-center justify-end gap-2">
        {restoring && (
          <span className="mr-auto text-[12.5px] text-secondary-ink" role="status">
            Restoring…
          </span>
        )}
        {!made && (
          <Button type="button" variant="outline" size="sm" onClick={back} disabled={restoring}>
            Back
          </Button>
        )}
        <Button type="submit" size="sm" disabled={made ? false : !canRestore}>
          {made ? 'Open Chat' : 'Restore'}
        </Button>
      </div>
    </form>
  )
}
