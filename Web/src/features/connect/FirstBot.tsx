/**
 * Port of UsualUI/Profile/FirstBotView.swift, StarterChips.swift and Connect/FirstBotSheet.swift:
 * "What should it help with?", a new user's first Bot in one tap. Picking what it's for fills in a
 * name, a drawn picture and a role (`botStarters`); Edit changes any of them, and Create makes the
 * Bot as New Bot does, then opens its chat. Not Now is for those who'd rather look around first.
 * When Hermes says it has no model that works, how it should reply comes first (`PowerHermes`).
 */
import { useEffect, useId, useState } from 'react'
import { AgentAvatar, avatarArt } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { newBotNote } from '@/features/profile/NewBot'
import { PowerHermes } from '@/features/setup/FreeModel'
import { useShellNavigation } from '@/features/shell/navigation'
import { cn } from '@/lib/utils'
import { preparePicture } from '@/model/bots/botPictureFile'
import { type BotStarter, botStarters, pickStarter, starterPicture } from '@/model/bots/botStarters'
import { createBot, longestBotName, type NewBot } from '@/model/bots/editing'
import { firstRun } from '@/model/firstRun'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { botName, botNameProblem } from '@/model/roster/botName'
import { modelSetup } from '@/model/setup/modelSetup'

/** The six chips, wrapping onto as many rows as they need. */
export function StarterChips({ selected, pick, centered = false, disabled = false }: { selected: BotStarter | null; pick: (starter: BotStarter) => void; centered?: boolean; disabled?: boolean }) {
  return (
    <div role="group" aria-label="What it’s for" className={cn('flex flex-wrap gap-2', centered && 'justify-center')}>
      {botStarters.map((starter) => {
        const isOn = starter.id === selected?.id
        return (
          <button
            key={starter.id}
            type="button"
            aria-pressed={isOn}
            disabled={disabled}
            onClick={() => pick(starter)}
            className={cn(
              'cursor-pointer rounded-full border px-3.5 py-2 text-[15px] whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:opacity-70 disabled:cursor-default',
              isOn ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-pane text-ink hover:bg-selection'
            )}
          >
            {starter.title}
          </button>
        )
      })}
    </div>
  )
}

/** "I'm new", signed in: their first Bot, over the app until made or Not Now. */
export function FirstBotHost() {
  const app = useApp()
  const run = useModel(firstRun(app))
  const gateway = useActiveGateway()
  const navigation = useShellNavigation()
  const open = run.requestedFirstBot && gateway !== null && !app.showsConnect
  const setup = useModel(gateway ? modelSetup(gateway) : null)
  useModel(gateway)
  const online = gateway?.linkState.kind === 'online' || gateway?.isDemo === true
  useEffect(() => {
    if (open && online) void setup?.refresh()
  }, [open, online, setup])
  // Hermes said it can't reply. A Hermes without that check never asks here.
  const needsModel = setup?.needsModel === true
  return (
    <Dialog open={open} onOpenChange={(next) => !next && run.closeFirstBot()}>
      <DialogContent className="max-h-[min(720px,calc(100%-32px))] overflow-y-auto bg-window shadow-float sm:max-w-[460px]" onInteractOutside={(event) => event.preventDefault()} showCloseButton={false}>
        <div className="-mb-2 flex justify-end">
          <Button type="button" variant="ghost" size="sm" className="text-secondary-ink" onClick={() => run.closeFirstBot()}>
            Not Now
          </Button>
        </div>
        {open && gateway && needsModel && setup && (
          <>
            <DialogTitle className="sr-only">How should Hermes reply?</DialogTitle>
            <PowerHermes setup={setup} online={online} />
          </>
        )}
        {open && gateway && !needsModel && (
          <FirstBotView
            gateway={gateway}
            created={(id) => {
              run.closeFirstBot()
              navigation.openContact(id)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

export function FirstBotView({ gateway, created }: { gateway: GatewayModel; created: (contactId: string) => void }) {
  useModel(gateway)
  const [starter, setStarter] = useState<BotStarter | null>(null)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  /** The picture as it will be sent: the starter's drawn face, or one you chose. */
  const [picture, setPicture] = useState<string | null>(null)
  const [character, setCharacter] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const ids = { name: useId(), role: useId(), nameNote: useId() }
  const typed = botName(name)
  // Once Create is pressed the Bot being made is listed, so its own name would read as taken.
  const nameProblem = !isCreating && !made ? botNameProblem(typed, gateway.takenBotNames) : null
  const unavailable = gateway.botEditingUnavailable
  const canCreate = starter !== null && !isCreating && !made && nameProblem === null && unavailable === null && name.trim().length <= longestBotName
  const locked = isCreating || made !== null

  // The starter's face, drawn as the app draws one, so the Bot wears it in every app.
  useEffect(() => {
    if (!character) return
    let live = true
    void starterPicture(character, avatarArt(character)).then((drawn) => live && setPicture(drawn))
    return () => {
      live = false
    }
  }, [character])

  const pick = (picked: BotStarter) => {
    const filled = pickStarter(picked, gateway.takenBotNames)
    setStarter(picked)
    setName(filled.name)
    setRole(picked.role)
    setPicture(null)
    setCharacter(filled.character)
    setProblem(null)
  }
  const choosePicture = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      void preparePicture(file).then((square) => {
        if (!square) return setProblem('That file isn’t a picture Usual Bot can read.')
        setProblem(null)
        setCharacter(null)
        setPicture(square)
      })
    })
    input.click()
  }
  const submit = async () => {
    if (!canCreate) return
    setIsCreating(true)
    setIsEditing(false)
    setProblem(null)
    const description = role.trim()
    try {
      const bot = await createBot(gateway, typed, description || null, picture)
      setIsCreating(false)
      const note = newBotNote(bot, typed.title)
      if (note) setMade({ bot, note })
      else created(bot.id)
    } catch (error) {
      setProblem(`${typed.title} wasn’t made. ${describeError(error)}`)
      setIsCreating(false)
    }
  }

  return (
    <form
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        if (made) created(made.bot.id)
        else void submit()
      }}
    >
      <DialogTitle className="mt-2 text-center text-[25px] font-bold text-ink">What should it help with?</DialogTitle>
      <DialogDescription className="mt-1 mb-4 text-center text-[15px] text-secondary-ink">You can make more Bots later.</DialogDescription>
      <StarterChips selected={starter} pick={pick} centered disabled={locked} />
      {starter && (
        <div className="mt-5 flex flex-col gap-3 rounded-[20px] bg-pane p-4">
          <div className="flex items-start gap-3.5">
            <AgentAvatar contact={{ id: typed.profile || 'new', kind: 'agent', activity: 'idle', details: undefined, tint: undefined }} picture={picture} size={58} showsStatus={false} />
            {isEditing ? (
              <fieldset disabled={locked} className="m-0 flex min-w-0 flex-1 flex-col gap-1.5 border-0 p-0">
                <label htmlFor={ids.name} className="sr-only">
                  Name
                </label>
                <Input
                  id={ids.name}
                  autoFocus
                  value={name}
                  placeholder="Bot name"
                  maxLength={longestBotName + 20}
                  aria-invalid={name !== '' && nameProblem !== null}
                  aria-describedby={ids.nameNote}
                  onChange={(event) => setName(event.target.value)}
                />
                <label htmlFor={ids.role} className="sr-only">
                  Role
                </label>
                <Textarea id={ids.role} rows={2} className="min-h-14" value={role} placeholder="What it’s for" onChange={(event) => setRole(event.target.value)} />
              </fieldset>
            ) : (
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[19px] font-semibold text-ink">{name}</span>
                {role && <span className="text-[14px] text-secondary-ink">{role}</span>}
              </div>
            )}
            {!isEditing && (
              <Button type="button" variant="ghost" size="sm" className="text-secondary-ink" aria-label={`Edit ${name}`} disabled={locked} onClick={() => setIsEditing(true)}>
                Edit
              </Button>
            )}
          </div>
          {isEditing && (
            <>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={choosePicture}>
                  Choose Picture…
                </Button>
                <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={nameProblem !== null} onClick={() => setIsEditing(false)}>
                  Done
                </Button>
              </div>
              {name !== '' && nameProblem && (
                <p id={ids.nameNote} className="text-[13px] text-danger">
                  {nameProblem}
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="mt-3.5 flex flex-col gap-2 text-[14px]">
        {made && <p className="whitespace-pre-wrap text-ink">{made.note}</p>}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
        {unavailable && !made && <p className="text-secondary-ink">{unavailable}</p>}
      </div>
      <Button type="submit" size="lg" className="mt-4 w-full" disabled={made ? false : !canCreate}>
        {made ? 'Open Chat' : isCreating ? 'Creating…' : typed.title ? `Create ${typed.title}` : 'Create'}
      </Button>
    </form>
  )
}
