/**
 * Port of UsualUI/Connect/HermesList.swift's Mac half, WelcomeView.swift's `LocalHermesCard` and
 * HermesKit/Gateway/LocalHermes.swift's `lookForLocalHermes`: the Hermes on this Mac, offered to
 * connect to when it answers. Usual Bot Desktop's main process looks (Desktop/src/thisMac.ts); in a
 * browser nothing looks and nothing here shows.
 */
import type { HermesHere } from '@shared/desktop'
import { Monitor } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { desktop } from '@/lib/desktop'
import { useApp } from '@/model/react'
import { stopwatch, watch } from '@/model/watch/watch'

/** The demo contacts nothing: a made-up Hermes shows, and Get Hermes keeps looking, so both can be seen. */
const demoHermes: HermesHere = { address: 'http://127.0.0.1:9120', version: '0.23.6', signInRequired: true, canSignIn: true }

/**
 * The Hermes on this Mac: `undefined` until the first look ends, `null` when none answers. `every`
 * looks again that often in ms, so turning on Web Access shows without a click. `waiting` is Get
 * Hermes, which waits for one.
 */
export function useHermesHere(every: number | null = null, waiting = false): HermesHere | null | undefined {
  const { isDemo } = useApp()
  const [here, setHere] = useState<HermesHere | null | undefined>(undefined)
  useEffect(() => {
    const look = desktop?.hermesHere
    if (!look) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let last: string | undefined
    let live = true
    const again = async () => {
      const ms = stopwatch()
      const found = isDemo ? (waiting ? null : demoHermes) : await look().catch(() => null)
      if (!live) return
      const said = JSON.stringify(found)
      if (said !== last) {
        last = said
        watch('connect.this_mac', { found: found !== null, can_sign_in: found?.canSignIn, ms: ms() })
        setHere(found)
      }
      if (every !== null) timer = setTimeout(() => void again(), every)
    }
    void again()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [isDemo, every, waiting])
  return here
}

/** Its version, or with it what to change in Hermes first. */
export function hermesHereDetail(here: HermesHere): string {
  const version = `Hermes ${here.version}`
  if (here.canSignIn) return version
  // No sign-in means Web Access is off; a sign-in without the app's flow is an older Hermes.
  return `${version} · ${here.signInRequired ? 'Update Hermes to connect' : 'Turn on Web Access in Hermes'}`
}

/** The connect screen's "On this Mac": one button, named for the Mac, or what to change in Hermes. */
export function HermesHereRow({ here, disabled, onConnect }: { here: HermesHere; disabled: boolean; onConnect: () => void }) {
  const label = (
    <>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-selection text-ink">
        <Monitor className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-medium text-ink">This Mac</span>
        <span className="text-[13px] text-secondary-ink">{hermesHereDetail(here)}</span>
      </span>
    </>
  )
  return (
    <section aria-label="On this Mac" className="grid gap-2">
      <h2 className="text-[12.5px] text-secondary-ink">On this Mac</h2>
      {here.canSignIn ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onConnect}
          className="-mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left outline-none hover:bg-selection focus-visible:bg-selection disabled:cursor-default disabled:opacity-50"
        >
          {label}
          <span className="shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-[14px] font-semibold text-primary-foreground">Connect</span>
        </button>
      ) : (
        <div className="flex items-center gap-3 py-1.5">{label}</div>
      )}
    </section>
  )
}

/** The Welcome's "Hermes is on this Mac", with Connect, or what to turn on first. */
export function HermesHereCard({ here, onConnect }: { here: HermesHere; onConnect: () => void }) {
  return (
    <section aria-label="Hermes is on this Mac" className="flex min-h-[60px] items-center gap-3 rounded-xl border border-border bg-surface px-4 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-medium text-ink">Hermes is on this Mac</span>
        <span className="text-[13px] text-secondary-ink">{here.canSignIn ? `Hermes ${here.version}` : 'In Hermes: Settings › Web Access › Start.'}</span>
      </span>
      {here.canSignIn && (
        <Button type="button" size="sm" className="rounded-full" onClick={onConnect}>
          Connect
        </Button>
      )}
    </section>
  )
}
