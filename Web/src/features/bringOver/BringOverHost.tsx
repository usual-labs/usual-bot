/**
 * Port of UsualUI/BringOver/BringOverFlow.swift's `bringsOver(model:)`, BringOverArrivalSheet.swift
 * and BringOverSection.swift. Mounted once in the shell: Bring Over when asked for
 * (`bringOverRequests`), and "<Names> are here" once an import's Bots arrive. Their routines wait,
 * paused, until you turn them on, and what couldn't come over goes to the main Bot to rebuild.
 */
import { ArrowLeftRight, CheckCircle2, Clock, Download } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { askHermes } from '@/features/askHermes/askHermes'
import { BringOverFlow, bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { BringOverCountRow } from '@/features/bringOver/BringOverParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { SettingsSection } from '@/features/settings/parts'
import { useShellNavigation } from '@/features/shell/navigation'
import { rebuildLeftBehindMessage } from '@/model/bringOver/bringOverSource'
import { arrivalNames, type BringOverArrival, bringOverArrival, bringOverStore, finishBringOver, pausedRoutines, turnOnRoutines, welcomeArrivals } from '@/model/bringOver/bringingOver'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { mainBot } from '@/model/mainBot'
import { type Observable, useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'

/** Settings' row for Bring Over, in a section of its own. */
export function BringOverSection() {
  return (
    <SettingsSection title="Bring Over" footer="Your main Bot brings them over with Hermes’s importer.">
      <button
        type="button"
        onClick={() => bringOverRequests.open()}
        aria-description="Brings Bots over from Grok Bot, OpenClaw and others"
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
      >
        <Download aria-hidden="true" className="size-4 text-secondary-ink" />
        Bring over another bot
      </button>
    </SettingsSection>
  )
}

export function BringOverHost() {
  const requests = useModel(bringOverRequests)
  const gateway = useActiveGateway()
  useModel(gateway)
  useModel(bringOverStore)
  // The arrival waits for the main Bot's reply to end.
  const main = gateway ? mainBot(gateway) : null
  useModel(main && gateway ? gateway.existingThread(main.id) : null)
  const navigation = useShellNavigation()

  if (requests.shown) {
    return (
      <BringOverFlow
        gateway={gateway}
        progress={requests.progress}
        opened={(id) => {
          requests.close()
          navigation.openContact(id)
        }}
        close={() => requests.close()}
      />
    )
  }
  const arrival = gateway ? bringOverArrival(gateway) : null
  if (!gateway || !arrival) return null
  return (
    <ArrivalSheet
      key={arrival.moving.startedAt}
      gateway={gateway}
      arrival={arrival}
      done={(next) => {
        finishBringOver(gateway)
        if (next.kind === 'open') navigation.openContact(next.id)
        else if (next.kind === 'askHermes') askHermes({ message: next.message })
      }}
    />
  )
}

type Next = { kind: 'nothing' } | { kind: 'open'; id: string } | { kind: 'askHermes'; message: string }

/** Re-renders when any of `models` changes. */
function useModels(models: Observable[]) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = models.map((model) => model.subscribe(listener))
      return () => stops.forEach((stop) => stop())
    },
    [models]
  )
  useSyncExternalStore(subscribe, () => models.map((model) => model.snapshot()).join(','))
}

function ArrivalSheet({ gateway, arrival, done }: { gateway: GatewayModel; arrival: BringOverArrival; done: (next: Next) => void }) {
  const { moving, bots } = arrival
  const botsKey = bots.map((bot) => bot.id).join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same Bots, by ID
  const lists = useMemo(() => bots.map((bot) => profileFeatures(gateway).routines(bot)), [gateway, botsKey])
  useModels(lists)
  const [turnedOn, setTurnedOn] = useState(false)
  useEffect(() => {
    void welcomeArrivals(gateway, bots)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per arrival
  }, [gateway, botsKey])
  const paused = pausedRoutines(gateway, bots).length
  const first = bots[0]
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  return (
    <SheetForm
      title={`${arrivalNames(arrival)} are here`}
      cancel={() => done({ kind: 'nothing' })}
      action={first ? { title: `Open ${first.name}`, perform: () => done({ kind: 'open', id: first.id }) } : null}
    >
      <div className="flex flex-col items-center gap-3">
        <div aria-hidden="true" className="flex -space-x-2.5">
          {bots.slice(0, 4).map((bot) => (
            <AgentAvatar key={bot.id} contact={{ ...bot, activity: 'idle' }} size={56} showsStatus={false} className="rounded-full ring-2 ring-window" />
          ))}
        </div>
        <p className="text-center text-[13px] text-secondary-ink">
          {`With ${plural(moving.notes, 'note', 'notes')}, ${plural(moving.skills, 'skill', 'skills')} and ${plural(moving.routines, 'routine', 'routines')}.`}
        </p>
      </div>
      {(turnedOn || paused > 0 || moving.leftBehind.length > 0) && (
        <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">
          {turnedOn ? (
            <BringOverCountRow icon={CheckCircle2} title="Routines are on" detail="They run here now" />
          ) : paused > 0 ? (
            <BringOverCountRow
              icon={Clock}
              title={paused === 1 ? '1 routine is paused' : `${paused} routines are paused`}
              detail="Turn them on once Grok Bot’s are off"
              trailing={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-description="Turns on the routines that came over"
                  onClick={() => {
                    turnOnRoutines(gateway, bots)
                    setTurnedOn(true)
                  }}
                >
                  Turn On
                </Button>
              }
            />
          ) : null}
          {moving.leftBehind.length > 0 && (
            <BringOverCountRow
              icon={ArrowLeftRight}
              title={`${moving.leftBehind.length} couldn’t come over`}
              detail={moving.leftBehindLine}
              trailing={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-description="Writes a message for your main Bot to rebuild them here"
                  onClick={() => done({ kind: 'askHermes', message: rebuildLeftBehindMessage(moving.bots, moving.leftBehind) })}
                >
                  Ask Hermes
                </Button>
              }
            />
          )}
        </div>
      )}
      {lists.map((list) =>
        list.problem ? (
          <p key={list.profile} className="text-[13px] text-danger select-text" role="alert">
            {list.problem}
          </p>
        ) : null
      )}
    </SheetForm>
  )
}
