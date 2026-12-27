/**
 * Port of UsualUI/Connect/ConnectView.swift: the gateway's address, then its sign-in.
 *
 * With a password our server signs in by itself. Other providers open the gateway's own page, which
 * ends on a 127.0.0.1 address that doesn't load (the gateway returns only there); pasting that
 * address here finishes the sign-in. `notice` says why it's asking (a sign-in that ended);
 * `onCancel` goes back to the gateway in use. Gateways this server keeps signed out are offered
 * again, one step from signed in.
 *
 * From the Welcome (FirstRunFlow) it has Back and a line about the way in chosen (`note`). A setup
 * code said yes to (`setup`) skips the address: it's added, with the code's name, at once. A failed
 * sign-in shows its `UB-SIGNIN-…` code with Report a Problem. In Usual Bot Desktop the Hermes on
 * this Mac is offered first, when one answers (`ThisMac.tsx`).
 */
import type { AppInfo, GatewaySummary, SignInProvider } from '@shared/api'
import { ChevronLeft, ExternalLink, Loader2, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { api, ApiFailure } from '@/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { ErrorCodeLine } from '@/features/report/ErrorCodeLine'
import { type ErrorCode, signInCode } from '@/model/report/errorCode'
import { HermesHereRow, useHermesHere } from '@/features/connect/ThisMac'
import { useApp } from '@/model/react'
import { type GatewaySetup, gatewaySetups, setupChoice, setupWords } from '@/model/setup/gatewaySetup'
import hermesMark from '@artwork/hermes-mark.png'
import { isDesktop, newTab } from '@/lib/desktop'

export function ConnectView({
  info,
  onChange,
  gateway: given,
  notice,
  adding = false,
  onCancel,
  note,
  onBack,
  setup,
  onSetupUsed,
  footer
}: {
  info: AppInfo
  onChange: () => void
  /** The gateway to sign in to again, such as one whose sign-in ended. */
  gateway?: GatewaySummary
  notice?: string | null
  /** Add Gateway brought you here from a gateway you can go back to. */
  adding?: boolean
  onCancel?: () => void
  /** Why the Welcome brought you here: "Connect to Hermes, then bring your bot over." */
  note?: { text: string; link?: { title: string; href: string } } | null
  /** Back to the Welcome. */
  onBack?: () => void
  /** A setup code said yes to: added at once, under the code's name. */
  setup?: GatewaySetup | null
  onSetupUsed?: () => void
  /** Under the card: Scan Code, and Hermes Cloud's machines while adding. */
  footer?: ReactNode
}) {
  const [gateway, setGateway] = useState<GatewaySummary | undefined>(given)
  // A gateway added in this form, not one the server already kept: going back forgets it.
  const [added, setAdded] = useState(false)
  const [address, setAddress] = useState(setup?.address ?? info.allowedGateways[0] ?? '')
  const [providers, setProviders] = useState<SignInProvider[] | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [browserURL, setBrowserURL] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [problemCode, setProblemCode] = useState<ErrorCode | null>(null)
  const signedOut = info.gateways.filter((item) => !item.signedIn)
  const app = useApp()
  const here = useHermesHere()

  useEffect(() => {
    if (!gateway) return
    let cancelled = false
    api.providers(gateway.id).then(
      (list) => !cancelled && setProviders(list),
      () => !cancelled && setProviders([{ name: 'basic', password: true }])
    )
    return () => {
      cancelled = true
    }
  }, [gateway])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    setProblemCode(null)
    try {
      await work()
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.')
      setProblemCode(signInCode(error))
    } finally {
      setBusy(false)
    }
  }
  const choose = (next: GatewaySummary | undefined, isNew = false) => {
    setGateway(next)
    setAdded(isNew)
    setProviders(null)
    setBrowserURL(null)
    setPasted('')
    setProblem(null)
    setProblemCode(null)
  }

  /** One the server had already is given back as it is: going back must not forget that one. */
  const add = async (request: { address: string; name?: string }) => {
    const next = await api.addGateway(request)
    choose(next, !info.gateways.some((item) => item.id === next.id))
  }
  const connectHere = (address: string) => {
    if (app.isDemo) return gatewaySetups(app).showProblem(setupWords.demo)
    // One you're signed in to already is switched to, as with its setup code.
    const choice = setupChoice(app, { address, name: null })
    if (choice.kind === 'switchTo') return app.switchTo(choice.id)
    void run(() => add({ address }))
  }

  // A setup code said yes to: its address is added at once, under the code's name.
  const usedSetup = useRef(false)
  useEffect(() => {
    if (!setup || usedSetup.current || given) return
    usedSetup.current = true
    onSetupUsed?.()
    void run(() => add({ address: setup.address, name: setup.name ?? undefined }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the code this screen opened with
  }, [setup])

  const passwordProvider = providers?.find((provider) => provider.password)
  const otherProviders = providers?.filter((provider) => !provider.password) ?? []

  return (
    <main className="grid min-h-full place-items-center bg-window px-4 py-10">
      <div className="w-full max-w-sm">
        {onBack && (
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2 text-secondary-ink" disabled={busy} onClick={onBack}>
            <ChevronLeft aria-hidden="true" />
            Back
          </Button>
        )}
        <img src={hermesMark} alt="" className="mx-auto mb-5 size-20 rounded-full bg-artwork-fill p-2 shadow-float" />
        <h1 className="mb-1.5 text-center text-[22px] font-semibold text-ink">{adding ? 'Add a Gateway' : 'Connect to Hermes'}</h1>
        <p className="mb-8 text-center text-[14px] text-secondary-ink">
          {adding ? 'Sign in to another Hermes gateway. You can switch between them at any time.' : 'Sign in to your Hermes gateway to see your Bots.'}
        </p>
        {note && (
          <div className="-mt-5 mb-6 flex flex-col items-center gap-1 text-center text-[13.5px] text-ink">
            <p>{note.text}</p>
            {note.link && (
              <a href={note.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
                {note.link.title}
                <ExternalLink aria-hidden="true" className="size-3" />
                <span className="sr-only">({`opens ${newTab}`})</span>
              </a>
            )}
          </div>
        )}

        {notice && (
          <p role="alert" className="mb-3 text-center text-[13px] text-danger">
            {notice}
          </p>
        )}
        <div className="rounded-card bg-surface p-5 shadow-float">
          {!gateway ? (
            <div className="grid gap-4">
              {here && <HermesHereRow here={here} disabled={busy} onConnect={() => connectHere(here.address)} />}
              {signedOut.length > 0 && (
                <section aria-label="Signed out" className="grid gap-2">
                  <p className="text-[12.5px] text-secondary-ink">{isDesktop ? 'Signed out on this Mac.' : 'Signed out on this server.'} Choose one to sign in again.</p>
                  {signedOut.map((item) => (
                    <div key={item.id} className="flex items-center gap-2">
                      <Button type="button" variant="secondary" className="min-w-0 flex-1 justify-start" disabled={busy} onClick={() => choose(item)}>
                        <span className="truncate">Sign in to {gatewayName(item)}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${gatewayName(item)}`}
                        title={isDesktop ? 'Remove from this Mac' : 'Remove from this server'}
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api.removeGateway(item.id)
                            onChange()
                          })
                        }
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </section>
              )}
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(() => add({ address }))
                }}
              >
                <Label htmlFor="address">{here ? 'Or type its address' : 'Gateway address'}</Label>
                <Input
                  id="address"
                  autoFocus
                  autoComplete="url"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="100.101.102.103:9119 or hermes.example.com"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                />
                <p className="text-[12.5px] text-secondary-ink">The address of your Hermes gateway’s Webapp, as {isDesktop ? 'this Mac' : 'this server'} reaches it.</p>
                <Button type="submit" disabled={busy || !address.trim()}>
                  Continue
                </Button>
              </form>
            </div>
          ) : browserURL ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => {
                  await api.finishBrowserSignIn(gateway.id, pasted)
                  onChange()
                })
              }}
            >
              <p className="flex items-center gap-2 text-[13px] text-secondary-ink">
                <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                Finish signing in to {gatewayName(gateway)} in your browser.
              </p>
              <p className="text-[13px]">
                The gateway’s page ends on a <span className="font-mono">127.0.0.1</span> address that doesn’t load. Copy that whole address from the
                address bar and paste it here within two minutes.
              </p>
              <Button asChild variant="secondary">
                <a href={browserURL} target="_blank" rel="noreferrer">
                  Open the gateway’s sign-in
                </a>
              </Button>
              <Label htmlFor="callback" className="sr-only">
                The address the sign-in ended on
              </Label>
              <Input id="callback" autoFocus placeholder="http://127.0.0.1:53682/callback?code=…" value={pasted} onChange={(event) => setPasted(event.target.value)} />
              <Button type="submit" disabled={busy || !pasted.trim()}>
                Finish signing in
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setBrowserURL(null)}>
                Cancel
              </Button>
            </form>
          ) : (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => {
                  await api.signIn(gateway.id, { provider: passwordProvider?.name ?? 'basic', username, password })
                  onChange()
                })
              }}
            >
              <p className="truncate text-[13px] text-secondary-ink">{gatewayName(gateway)}</p>
              {providers === null && (
                <p role="status" className="flex items-center gap-2 text-[13px] text-secondary-ink">
                  <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
                  Asking the gateway how to sign in…
                </p>
              )}
              {passwordProvider && (
                <>
                  <Label htmlFor="username">Username</Label>
                  <Input id="username" autoComplete="username" autoFocus value={username} onChange={(event) => setUsername(event.target.value)} />
                  <Label htmlFor="password">Password</Label>
                  <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                  <Button type="submit" disabled={busy || !username || !password}>
                    Sign in
                  </Button>
                </>
              )}
              {otherProviders.map((provider) => (
                <Button
                  key={provider.name}
                  type="button"
                  variant={passwordProvider ? 'secondary' : 'default'}
                  disabled={busy}
                  onClick={() => void run(async () => setBrowserURL((await api.startBrowserSignIn(gateway.id, provider.name)).url))}
                >
                  Sign in with {provider.label ?? provider.name}
                </Button>
              ))}
              {!given && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      // One added here and never signed in isn't kept; one the server had stays, signed out.
                      if (added) await api.removeGateway(gateway.id)
                      choose(undefined)
                      if (added) onChange()
                    })
                  }
                >
                  Use another gateway
                </Button>
              )}
            </form>
          )}
          {problem && (
            <p role="alert" className="mt-3 text-[13px] text-danger">
              {problem}
            </p>
          )}
          {problem && problemCode && <ErrorCodeLine className="mt-1.5" code={problemCode} />}
        </div>
        {footer && !gateway && <div className="mt-4 flex flex-col gap-4">{footer}</div>}
        {onCancel && (
          <div className="mt-3 text-center">
            <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        )}

        <p className="mt-8 text-center text-[12px] text-secondary-ink">
          Usual Bot isn’t affiliated with Nous Research. Your sign-in stays on {isDesktop ? 'this Mac' : 'this server'} and your gateway.
        </p>
      </div>
    </main>
  )
}
