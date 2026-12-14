/**
 * Port of UsualUI/Thread/ModelPicker.swift (`ModelButton`, `ModelList`) and `ModelPicking` with
 * its alerts from ModelControls.swift: the chat's model as a button in the profile, opening a list
 * to pick from: the chat's provider first, the others folded, a search over all of them, and Make
 * Default at the foot. A popover beside the profile; on a phone, a sheet from the bottom.
 */
import { BadgeCheck, Check, ChevronDown, ChevronRight, ChevronsUpDown, Cpu, Search } from 'lucide-react'
import { useState } from 'react'
import { ScrollCueBox } from '@/components/ScrollCueBox'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { isBotDefault, type ModelGroup, modelGroups, shortModel } from '@/features/composer/modelChoices'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ChatModel, ModelSwitch } from '@/model/chat/chatModel'
import type { AgentDetails } from '@/model/contact'

interface Pick {
  model: string
  provider: string
  message: string
  /** Asked while making it the Bot's default, not while switching this chat. */
  asDefault: boolean
}

/** Switching a chat's model or saving it as the Bot's default can need a yes first (an expensive model) or fail. */
/** The list's rows, headings too, and its tallest on a wide page; a phone's sheet sets its height. */
const modelRows = { rows: 'button', limit: 360 }

export function useModelPicking(thread: ChatThread) {
  const [confirming, setConfirming] = useState<Pick | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const settle = (result: ModelSwitch, pick: Omit<Pick, 'message'> | null) => {
    if (result.kind === 'needsConfirmation' && pick) setConfirming({ ...pick, message: result.message })
    else if (result.kind === 'failed') setProblem(result.message)
  }
  const switchTo = async (model: string, provider: string, confirmed = false) => {
    settle(await thread.setModel(model, provider, confirmed), { model, provider, asDefault: false })
  }
  const makeDefault = async (confirmed = false) => {
    const current = thread.model
    settle(await thread.makeModelDefault(confirmed), current ? { model: current.name, provider: current.provider, asDefault: true } : null)
  }
  const alerts = (
    <>
      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          {confirming && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{confirming.asDefault ? `Make ${shortModel(confirming.model)} the default?` : `Switch to ${shortModel(confirming.model)}?`}</AlertDialogTitle>
                <AlertDialogDescription>{confirming.message}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{confirming.asDefault ? 'Cancel' : `Keep ${shortModel(thread.model?.name ?? '')}`}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void (confirming.asDefault ? makeDefault(true) : switchTo(confirming.model, confirming.provider, true))}>
                  {confirming.asDefault ? 'Make Default' : 'Switch'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={problem !== null} onOpenChange={(open) => !open && setProblem(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Couldn’t change the model</AlertDialogTitle>
            <AlertDialogDescription>{problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
  return { switchTo, makeDefault, alerts }
}

export type ModelPicking = ReturnType<typeof useModelPicking>

interface ModelButtonProps {
  thread: ChatThread
  model: ChatModel
  agentName: string
  agentDefault: AgentDetails | undefined
  picking: ModelPicking
  /** The phone's profile: a whole row, its name and icon with the model as its value. */
  asRow?: boolean
}

export function ModelButton({ asRow = false, ...props }: ModelButtonProps) {
  const [open, setOpen] = useState(false)
  const short = shortModel(props.model.name)
  if (asRow) {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Model: ${short}`}
          aria-description="Shows the models you can switch this chat to"
          className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-[14px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <Cpu className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
          <span className="flex-1">Model</span>
          <span className="flex min-w-0 items-center gap-1 text-secondary-ink">
            <span className="truncate">{short}</span>
            <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
          </span>
        </button>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="h-[75dvh] gap-0 rounded-t-[18px] bg-floating p-0">
            <SheetHeader className="pb-0">
              <SheetTitle>Model</SheetTitle>
              <SheetDescription className="sr-only">The models you can switch this chat to.</SheetDescription>
            </SheetHeader>
            <ModelList {...props} dismiss={() => setOpen(false)} phone />
          </SheetContent>
        </Sheet>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" title="Model for this chat" aria-label={`Model: ${short}`} aria-description="Shows the models you can switch this chat to" className="max-w-52 gap-1 rounded-full">
          <span className="truncate">{short}</span>
          <ChevronsUpDown className="size-3.5 text-secondary-ink" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[300px] overflow-hidden bg-floating p-0 shadow-float">
        <ModelList {...props} dismiss={() => setOpen(false)} phone={false} />
      </PopoverContent>
    </Popover>
  )
}

export function ModelList({ thread, agentName, agentDefault, picking, dismiss, phone }: Omit<ModelButtonProps, 'model' | 'asRow'> & { dismiss: () => void; phone: boolean }) {
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const model = thread.model
  if (!model) return null
  const groups = modelGroups(thread.modelProviders, model, query)
  const pick = (name: string, provider: string) => {
    dismiss()
    if (name === model.name && provider === model.provider) return
    void picking.switchTo(name, provider)
  }
  const row = (name: string, provider: string) => {
    const selected = name === model.name && provider === model.provider
    return (
      <button
        key={`${provider}/${name}`}
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={() => pick(name, provider)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-1.5 rounded-[7px] px-2 py-1.5 text-left text-[13px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8',
          selected && 'bg-ink/8'
        )}
      >
        <Check className={cn('size-3.5 shrink-0', !selected && 'opacity-0')} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{shortModel(name)}</span>
        {isBotDefault(agentDefault, name, provider) && <span className="shrink-0 truncate text-[11px] text-secondary-ink">{agentName}’s default</span>}
      </button>
    )
  }
  const section = (group: ModelGroup) => {
    const isCurrent = group.provider.slug === model.provider
    const folds = !isCurrent && query === ''
    const isOpen = !folds || opened.has(group.provider.slug)
    const toggle = () =>
      setOpened((before) => {
        const next = new Set(before)
        if (!next.delete(group.provider.slug)) next.add(group.provider.slug)
        return next
      })
    return (
      <div key={group.provider.slug} role="group" aria-label={group.provider.name}>
        <button
          type="button"
          disabled={!folds}
          onClick={toggle}
          aria-expanded={folds ? isOpen : undefined}
          className="flex w-full items-center gap-1 px-2 pt-2 pb-[3px] text-left text-[11px] text-secondary-ink outline-none enabled:cursor-pointer focus-visible:underline"
        >
          <span className="flex-1 font-semibold uppercase">{group.provider.name}</span>
          {folds && (
            <>
              <span>{group.models.length === 1 ? '1 model' : `${group.models.length} models`}</span>
              {isOpen ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
            </>
          )}
        </button>
        {isOpen && group.models.map((name) => row(name, group.provider.slug))}
      </div>
    )
  }
  return (
    <div className={cn('flex min-h-0 flex-col', phone && 'flex-1')}>
      <label className="m-2 flex items-center gap-1.5 rounded-full bg-ink/8 px-2.5 py-[7px]">
        <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search models"
          aria-label="Search models"
          autoFocus={!phone}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-secondary-ink"
        />
      </label>
      <div className="border-t border-border" />
      <ScrollCueBox role="group" aria-label="Models" cueColor="var(--floating)" partRows={phone ? null : modelRows} frameClassName={phone ? 'flex min-h-0 flex-1 flex-col' : undefined} className={cn('thin-scroll overflow-y-auto p-1.5', phone ? 'min-h-0 flex-1' : 'max-h-[360px]')}>
        {thread.modelProviders.length === 0 ? (
          // The catalogue hasn't arrived (or can't): the current model, at least.
          row(model.name, model.provider)
        ) : groups.length === 0 ? (
          <p className="p-2.5 text-[13px] text-secondary-ink">No models match “{query}”.</p>
        ) : (
          groups.map(section)
        )}
      </ScrollCueBox>
      <div className="flex items-center gap-2 border-t border-border p-2.5">
        <span className="flex-1 text-[11.5px] text-secondary-ink">Changes this chat only</span>
        {isBotDefault(agentDefault, model.name, model.provider) ? (
          <span className="flex items-center gap-1 truncate text-[11.5px] text-secondary-ink">
            <BadgeCheck className="size-3.5" aria-hidden="true" />
            {agentName}’s Default
          </span>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2.5 text-[12px]"
            title={`Use ${shortModel(model.name)} in ${agentName}’s other chats, routines and rooms too`}
            onClick={() => {
              dismiss()
              void picking.makeDefault()
            }}
          >
            Make Default for {agentName}
          </Button>
        )}
      </div>
    </div>
  )
}
