import { useEffect, useState } from 'react'
import { api, ApiFailure } from '@/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createDemoApp } from '@/demo'
import { ConnectView } from '@/features/connect/ConnectView'
import { Shell } from '@/features/shell/Shell'
import { AppModel } from '@/model/AppModel'
import { useModel } from '@/model/observable'
import { AppProvider } from '@/model/react'

/**
 * Loads what the server knows (gateways, build, update) into the app model, then shows sign-in
 * until a gateway is signed in, and the app after that. Demo mode (`USUALBOT_DEMO=1`) never connects.
 */
export function App() {
  const [app, setApp] = useState<AppModel | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let made: AppModel | null = null
    let cancelled = false
    api.app().then(
      (info) => {
        if (cancelled) return
        made = info.demo ? createDemoApp(info) : new AppModel(info)
        made.start()
        // For looking at the model from a headless browser while developing.
        if (import.meta.env.DEV) (window as { usualBot?: AppModel }).usualBot = made
        setApp(made)
      },
      (error: unknown) => {
        if (!cancelled) setProblem(error instanceof ApiFailure ? error.message : 'Can’t reach the Usual Bot server.')
      }
    )
    return () => {
      cancelled = true
      made?.stop()
    }
  }, [])

  return (
    <TooltipProvider delayDuration={500}>
      {app ? (
        <AppProvider app={app}>
          <Screen app={app} />
        </AppProvider>
      ) : (
        <div className="grid h-full place-items-center text-secondary-ink">{problem ? <p className="max-w-sm text-center">{problem}</p> : null}</div>
      )}
      <Toaster />
    </TooltipProvider>
  )
}

/** Sign-in while the app asks for it (nothing signed in, Add Gateway, a sign-in that ended), the app otherwise. */
function Screen({ app }: { app: AppModel }) {
  useModel(app)
  const reload = () => void app.reload()
  const info = { ...app.info, gateways: app.gateways }
  if (app.showsConnect) {
    return (
      <ConnectView
        key={`${app.connect?.gatewayId ?? 'new'}:${app.connect?.problem ?? ''}`}
        info={info}
        onChange={reload}
        notice={app.connect?.problem ?? null}
        onCancel={app.returnGatewayId ? () => app.cancelAddingGateway() : undefined}
      />
    )
  }
  return <Shell info={info} onChange={reload} />
}
