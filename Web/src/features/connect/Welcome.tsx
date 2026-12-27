/**
 * Port of UsualUI/Connect/WelcomeView.swift, FirstRunFlow.swift and GetHermesView.swift, for the
 * browser: the first screen when this Usual Bot server keeps no gateway. How are you starting?
 *
 * - I use Hermes: its address (the connect screen).
 * - I'm moving from another bot: the address with "Connect to Hermes first", then Bring Over once
 *   signed in (`FirstRun.requestedBringOver`).
 * - I'm new to this: a browser can't install Hermes, so Get Hermes says where it runs and how to
 *   get it, with Hermes Cloud and a server of your own leading back to the address.
 *
 * In Usual Bot Desktop a Hermes running on this Mac shows on top, to connect to in one click, and
 * Get Hermes keeps looking for one (`ThisMac.tsx`). Not here: the tailnet picker.
 */
import type { AppInfo } from '@shared/api'
import { ChevronLeft, ChevronRight, ExternalLink, Loader2 } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { ConnectView } from '@/features/connect/ConnectView'
import { SetupScanButton } from '@/features/connect/SetupScan'
import { HermesHereCard, useHermesHere } from '@/features/connect/ThisMac'
import { independenceLine } from '@/features/settings/About'
import { cn } from '@/lib/utils'
import type { AppModel } from '@/model/AppModel'
import { firstRun, type FirstRunPath } from '@/model/firstRun'
import { useModel } from '@/model/observable'
import { gatewaySetups, setupWords } from '@/model/setup/gatewaySetup'
import hermesMark from '@artwork/hermes-mark.png'
import { isDesktop, newTab } from '@/lib/desktop'

export const firstRunLinks = {
  hermesDownload: 'https://hermes-agent.nousresearch.com/desktop',
  hermesGuide: 'https://hermes-agent.nousresearch.com/docs/getting-started/installation',
  nousPortal: 'https://portal.nousresearch.com/',
  macApp: 'https://testflight.apple.com/join/y1wPqfUH',
  installCommand: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash'
}

/** Why the address screen shows, which picks its line. */
type AddressReason = 'hermes' | 'moving' | 'cloud' | 'server'
type Step = { kind: 'address'; reason: AddressReason; here?: string } | { kind: 'getHermes' }

function note(reason: AddressReason) {
  switch (reason) {
    case 'hermes':
      return null
    case 'moving':
      return { text: 'Connect to Hermes, then bring your bot over.' }
    case 'cloud':
      return { text: 'Paste your Hermes Cloud machine’s address from Nous Portal.', link: { title: 'Open Nous Portal', href: firstRunLinks.nousPortal } }
    case 'server':
      return { text: 'Start Hermes on your other computer, then enter its address.', link: { title: 'Open the Guide', href: firstRunLinks.hermesGuide } }
  }
}

/**
 * Signed out with no gateway kept: the Welcome and where its rows go, each with Back. A setup code
 * said yes to goes straight to the address screen, which adds it. `?demo-welcome` shows it in the
 * demo, which never connects.
 */
export function FirstRunFlow({ app, info, onChange }: { app: AppModel; info: AppInfo; onChange: () => void }) {
  const run = firstRun(app)
  const setups = useModel(gatewaySetups(app))
  const [steps, setSteps] = useState<Step[]>([])
  const step = steps[steps.length - 1]
  const accepted = setups.accepted
  const push = (next: Step) => setSteps((current) => [...current, next])
  const back = () => {
    const rest = steps.slice(0, -1)
    setSteps(rest)
    if (!rest.length) run.choose(null)
  }
  const choose = (path: FirstRunPath) => {
    run.choose(path)
    if (path === 'new') push({ kind: 'getHermes' })
    else push({ kind: 'address', reason: path === 'moving' ? 'moving' : 'hermes' })
  }
  /** The Hermes on this Mac: straight to its sign-in, as typing its address would. */
  const connectHere = (here: string) => {
    if (app.isDemo) return setups.showProblem(setupWords.demo)
    if (run.path === null) run.choose('hermes')
    push({ kind: 'address', reason: 'hermes', here })
  }

  // A code said yes to on the Welcome: its address screen, which adds it.
  useEffect(() => {
    if (accepted && step?.kind !== 'address') setSteps((current) => [...current, { kind: 'address', reason: run.path === 'moving' ? 'moving' : 'hermes' }])
  }, [accepted, step, run])

  if (step?.kind === 'address') {
    return (
      <ConnectView
        key={`${steps.length}:${setups.acceptedCount}`}
        info={info}
        onChange={onChange}
        note={note(step.reason)}
        onBack={back}
        setup={accepted ?? (step.here ? { address: step.here, name: null } : null)}
        onSetupUsed={() => setups.used()}
        footer={<SetupScanButton app={app} />}
      />
    )
  }
  if (step?.kind === 'getHermes') return <GetHermesView back={back} connectHere={connectHere} enterAddress={(reason) => push({ kind: 'address', reason })} />
  return <WelcomeView app={app} choose={choose} connectHere={connectHere} />
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center bg-window px-4 py-10">
      <div className="flex w-full max-w-[420px] flex-col gap-6">{children}</div>
    </main>
  )
}

function Heading({ title, line, back, mark = false }: { title: string; line: string; back?: () => void; mark?: boolean }) {
  return (
    <header className="flex flex-col items-center gap-1.5 text-center">
      {back && (
        <Button type="button" variant="ghost" size="sm" className="-ml-2 self-start text-secondary-ink" onClick={back}>
          <ChevronLeft aria-hidden="true" />
          Back
        </Button>
      )}
      {mark && <img src={hermesMark} alt="" className="mb-3 size-20 rounded-full bg-artwork-fill p-2 shadow-float" />}
      <h1 className="text-[26px] font-bold text-ink">{title}</h1>
      <p className="text-[15px] text-secondary-ink">{line}</p>
    </header>
  )
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      {title && <h2 className="px-1 text-[13px] text-secondary-ink">{title}</h2>}
      <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">{children}</div>
    </section>
  )
}

const rowClass = 'flex min-h-[60px] w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-selection focus-visible:bg-selection'

function RowText({ title, line }: { title: string; line: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-[15.5px] font-medium text-ink">{title}</span>
      <span className="text-[13px] text-secondary-ink">{line}</span>
    </span>
  )
}

function RowButton({ title, line, onClick }: { title: string; line: string; onClick: () => void }) {
  return (
    <button type="button" className={rowClass} onClick={onClick}>
      <RowText title={title} line={line} />
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
    </button>
  )
}

function RowLink({ title, line, href, onClick }: { title: string; line: string; href: string; onClick?: () => void }) {
  return (
    <a className={rowClass} href={href} target="_blank" rel="noreferrer" onClick={onClick}>
      <RowText title={title} line={line} />
      <ExternalLink aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
      <span className="sr-only">({`opens ${newTab}`})</span>
    </a>
  )
}

function Independent() {
  return <p className="text-center text-[12px] text-secondary-ink">{independenceLine}</p>
}

function WelcomeView({ app, choose, connectHere }: { app: AppModel; choose: (path: FirstRunPath) => void; connectHere: (address: string) => void }) {
  // Asks again now and then, so turning on Web Access shows here without a click.
  const here = useHermesHere(4_000)
  return (
    <Screen>
      <Heading title="Usual Bot" line={isDesktop ? 'Your AI Bots, on this Mac and on iPhone.' : 'Your AI Bots, in your browser, on Mac and on iPhone.'} mark />
      {here && <HermesHereCard here={here} onConnect={() => connectHere(here.address)} />}
      <Group title={here ? 'Or' : 'How are you starting?'}>
        <RowButton title={here ? 'I use Hermes somewhere else' : 'I use Hermes'} line="Connect to it" onClick={() => choose('hermes')} />
        <RowButton title="I’m moving from another bot" line="OpenClaw, Grok Bot, OpenBot…" onClick={() => choose('moving')} />
        <RowButton title="I’m new to this" line="Start from scratch" onClick={() => choose('new')} />
      </Group>
      <SetupScanButton app={app} />
      <Independent />
    </Screen>
  )
}

/**
 * "I'm new to this" in a browser: Hermes can't run in one, so the Mac's Get Hermes steps for a
 * computer, and Hermes Cloud or a server of your own, which lead back to the address.
 */
function GetHermesView({ back, connectHere, enterAddress }: { back: () => void; connectHere: (address: string) => void; enterAddress: (reason: AddressReason) => void }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Screen>
      <Heading title="Get Hermes" line={
          isDesktop
            ? 'Your Bots run on Hermes, a free app from Nous Research. It runs on a computer, this Mac or another, and Usual Bot talks to it.'
            : 'Your Bots run on Hermes, a free app from Nous Research. A browser can’t install it: it runs on a computer, and this page talks to it.'
        } back={back} />
      <Group title="On your computer">
        <div className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
          <StepNumber value={1} />
          <RowText title="Download Hermes" line="From Nous Research" />
          <Button asChild size="sm">
            <a href={firstRunLinks.hermesDownload} target="_blank" rel="noreferrer">
              Download
              <span className="sr-only">({`opens ${newTab}`})</span>
            </a>
          </Button>
        </div>
        <div className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
          <StepNumber value={2} />
          <RowText title="Open it and choose how to power it" line="“Free, start now” is fine" />
        </div>
        <div className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
          <StepNumber value={3} />
          <RowText title="In Hermes, turn on Web Access" line="Settings › Web Access › Start" />
        </div>
        <button
          type="button"
          className={cn(rowClass, 'min-h-11 text-[13.5px] text-ink')}
          onClick={() =>
            void navigator.clipboard?.writeText(firstRunLinks.installCommand).then(
              () => setCopied(true),
              () => undefined
            )
          }
        >
          <span role="status" className="flex-1">
            {copied ? 'Copied' : 'Copy Install Command for Terminal'}
          </span>
        </button>
      </Group>
      {isDesktop && <LookingHere connect={connectHere} />}
      <Button type="button" size="lg" onClick={() => enterAddress('hermes')}>
        Connect to It
      </Button>
      <Group title="Or">
        <RowLink title="I have a Mac" line="Usual Bot for Mac sets Hermes up for you" href={firstRunLinks.macApp} />
        <RowButton title="Hermes Cloud" line="Paste its address from Nous Portal" onClick={() => enterAddress('cloud')} />
        <RowButton
          title="My own server"
          line="Follow the guide"
          onClick={() => {
            window.open(firstRunLinks.hermesGuide, '_blank', 'noopener,noreferrer')
            enterAddress('server')
          }}
        />
      </Group>
      <p className="text-center text-[12.5px] text-secondary-ink">
        {isDesktop
          ? 'Usual Bot connects to Hermes from this Mac, so it needs to reach it: on this Mac, your network or Tailscale.'
          : 'The Usual Bot server this page comes from connects to Hermes, so it needs to reach it: on the same computer, your network or Tailscale.'}
      </p>
      <Independent />
    </Screen>
  )
}

/**
 * Under Get Hermes's steps in Usual Bot Desktop: what it found on this Mac so far. A Hermes that
 * becomes ready while it waits is connected to at once; one that was ready already waits for
 * Connect, so coming Back from a sign-in you stopped doesn't start another.
 */
function LookingHere({ connect }: { connect: (address: string) => void }) {
  const here = useHermesHere(3_000, true)
  const waited = useRef(false)
  const text = here?.canSignIn
    ? 'Hermes is ready on this Mac.'
    : here
      ? 'Hermes is running. Turn on Web Access to connect.'
      : 'Looking for Hermes on this Mac. Connects once it’s ready.'
  useEffect(() => {
    if (here === undefined) return
    if (waited.current) {
      announce(text)
      if (here?.canSignIn) connect(here.address)
    }
    waited.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each change of what's here, not of the parent's function
  }, [here])
  return (
    <p className="-mt-3 flex items-center gap-2 px-1 text-[13px] text-secondary-ink">
      {!here?.canSignIn && <Loader2 aria-hidden="true" className="size-3.5 shrink-0 motion-safe:animate-spin" />}
      {text}
      {here?.canSignIn && (
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-ink" onClick={() => connect(here.address)}>
          Connect
        </Button>
      )}
    </p>
  )
}

function StepNumber({ value }: { value: number }) {
  return (
    <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-selection text-[12.5px] font-semibold text-ink">
      {value}
    </span>
  )
}
