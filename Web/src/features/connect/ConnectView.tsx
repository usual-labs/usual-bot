import { useEffect, useState } from 'react'
import type { AppInfo, GatewaySummary, SignInProvider } from '@shared/api'
import { api, ApiFailure } from '@/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import hermesMark from '@artwork/hermes-mark.png'

/**
 * Sign-in, as the Mac's ConnectView: the gateway's address, then its sign-in. With a password the
 * server signs in by itself. Other providers open the gateway's own page, which ends on a
 * 127.0.0.1 address that doesn't load; pasting that address here finishes the sign-in. `notice`
 * says why it's asking (a sign-in that ended); `onCancel` goes back to the gateway in use.
 */
export function ConnectView({
  info,
  onChange,
  gateway: given,
  notice,
  onCancel
}: {
  info: AppInfo
  onChange: () => void
  gateway?: GatewaySummary
  notice?: string | null
  onCancel?: () => void
}) {
  const [gateway, setGateway] = useState<GatewaySummary | undefined>(given ?? info.gateways.find((item) => !item.signedIn))
  const [address, setAddress] = useState(info.allowedGateways[0] ?? '')
  const [providers, setProviders] = useState<SignInProvider[] | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [browserURL, setBrowserURL] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!gateway) return
    api.providers(gateway.id).then(setProviders, () => setProviders([{ name: 'basic', password: true }]))
  }, [gateway])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const passwordProvider = providers?.find((provider) => provider.password)
  const otherProviders = providers?.filter((provider) => !provider.password) ?? []

  return (
    <div className="grid min-h-full place-items-center bg-window px-4 py-10">
      <div className="w-full max-w-sm">
        <img src={hermesMark} alt="" className="mx-auto mb-5 size-16 rounded-full bg-white p-2 shadow-float" />
        <h1 className="mb-1 text-center text-xl font-medium">Usual Bot</h1>
        <p className="mb-8 text-center text-[13px] text-secondary-ink">A messenger for your Hermes Bots.</p>

        {notice && <p className="mb-3 text-center text-[13px] text-danger">{notice}</p>}
        <div className="rounded-card bg-surface p-5 shadow-float">
          {!gateway ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => setGateway(await api.addGateway({ address })))
              }}
            >
              <Label htmlFor="address">Gateway address</Label>
              <Input
                id="address"
                autoFocus
                placeholder="http://100.101.102.103:9119"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
              <p className="text-[12.5px] text-secondary-ink">The address of your Hermes gateway’s Webapp, as this server reaches it.</p>
              <Button type="submit" disabled={busy || !address.trim()}>
                Continue
              </Button>
            </form>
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
              <p className="text-[13px]">
                Sign in on the gateway’s page. It ends on a <span className="font-mono">127.0.0.1</span> address that doesn’t load:
                copy that whole address from the address bar and paste it here within two minutes.
              </p>
              <Button asChild variant="secondary">
                <a href={browserURL} target="_blank" rel="noreferrer">
                  Open the gateway’s sign-in
                </a>
              </Button>
              <Input placeholder="http://127.0.0.1:53682/callback?code=…" value={pasted} onChange={(event) => setPasted(event.target.value)} />
              <Button type="submit" disabled={busy || !pasted.trim()}>
                Finish signing in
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
              <p className="truncate text-[13px] text-secondary-ink">{gateway.address}</p>
              {(passwordProvider || !providers) && (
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
                  variant="secondary"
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
                      await api.removeGateway(gateway.id)
                      setGateway(undefined)
                      onChange()
                    })
                  }
                >
                  Use another gateway
                </Button>
              )}
            </form>
          )}
          {problem && <p className="mt-3 text-[13px] text-danger">{problem}</p>}
        </div>
        {onCancel && (
          <div className="mt-3 text-center">
            <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        )}

        <p className="mt-8 text-center text-[12px] text-secondary-ink">
          Usual Bot isn’t affiliated with Nous Research. Your sign-in stays on this server and your gateway.
        </p>
      </div>
    </div>
  )
}
