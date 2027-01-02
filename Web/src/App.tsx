import { useEffect, useState } from 'react'
import { api, ApiFailure } from '@/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createDemoApp } from '@/demo'
import { shadeDemo } from '@/demo/shades'
import { ConnectView } from '@/features/connect/ConnectView'
import { SetupScanButton } from '@/features/connect/SetupScan'
import { PageStartHosts } from '@/features/connect/StartHosts'
import { FirstRunFlow } from '@/features/connect/Welcome'
import { CloudMachinesSection } from '@/features/settings/gateway/CloudMachinesSection'
import { AppLockCover } from '@/features/lock/AppLockCover'
import { routeGatewayId, parseRoute } from '@/features/shell/routes'
import { KeychainWait, SavedSignInsLocked } from '@/features/shell/SavedSignIns'
import { MacGoBack } from '@/features/sidebar/MacUpdateCard'
import { MacUpdateScreen } from '@/features/updating/UpdateScreen'
import { ChatWindow } from '@/features/shell/ChatWindow'
import { Shell } from '@/features/shell/Shell'
import { AppModel } from '@/model/AppModel'
import { keepPlugin } from '@/model/checkup/keepPlugin'
import { updateWait } from '@/model/checkup/updateWait'
import { firstRun } from '@/model/firstRun'
import { useModel } from '@/model/observable'
import { keepSynced } from '@/model/settings/Synced'
import { gatewaySetups } from '@/model/setup/gatewaySetup'
import { AppProvider } from '@/model/react'
import { hostShells } from '@/model/terminal/terminalRelay'
import { desktop, serverGone } from '@/lib/desktop'
import { isOwnWindow } from '@/lib/ownWindow'
import type { SavedSignInLock } from '@shared/api'

/**
 * Loads what the server knows (gateways, build) into the app model, then shows sign-in
 * until a gateway is signed in, and the app after that. Demo mode (`USUALBOT_DEMO=1`) never connects.
 */
export function App() {
  const [app, setApp] = useState<AppModel | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [locked, setLocked] = useState<SavedSignInLock | null>(null)

  useEffect(() => {
    let made: AppModel | null = null
    let stopKeeping = () => {}
    let stopWaiting = () => {}
    let stopHosting = () => {}
    let stopSyncing = () => {}
    let cancelled = false
    api.app().then(
      (info) => {
        if (cancelled) return
        // Sign-ins that the Keychain couldn't open: no app until the person chooses.
        if (info.locked) return setLocked(info.locked)
        made = info.demo ? createDemoApp(info) : new AppModel(info)
        // The gateway in use is the main window's choice.
        made.keepsChoice = !isOwnWindow()
        made.start()
        // A window of its own leaves these to the main one.
        if (!isOwnWindow()) {
          stopKeeping = keepPlugin(made)
          stopWaiting = updateWait.begin(made)
          stopHosting = hostShells(made)
          stopSyncing = keepSynced(made)
        }
        if (made.isDemo) shadeDemo()
        // The demo's switches for You're In and the first Bot (`?demo-youre-in`, `?demo-first-bot`).
        if (made.isDemo) firstRun(made).showDemo(new URLSearchParams(window.location.search), made.active?.id ?? null)
        // A link or a reload names its gateway: go there before the stored one gets far connecting.
        const linked = routeGatewayId(parseRoute(window.location.pathname))
        if (linked) made.switchTo(linked)
        // For looking at the model from a headless browser while developing.
        if (import.meta.env.DEV) (window as { usualBot?: AppModel }).usualBot = made
        setApp(made)
      },
      (error: unknown) => {
        if (!cancelled) setProblem(error instanceof ApiFailure ? error.message : serverGone)
      }
    )
    return () => {
      cancelled = true
      stopWaiting()
      stopKeeping()
      stopHosting()
      stopSyncing()
      made?.stop()
    }
  }, [])

  return (
    <TooltipProvider delayDuration={500}>
      {/* The window's title bar: first, so what's clickable below it stays clickable (styles.css). */}
      {desktop && <div className="desktop-titlebar" aria-hidden="true" />}
      {locked ? (
        <SavedSignInsLocked reason={locked} onStartedOver={() => window.location.reload()} />
      ) : app ? (
        <AppProvider app={app}>
          <Screen app={app} />
          <PageStartHosts />
          {!isOwnWindow() && <MacUpdateScreen app={app} />}
        </AppProvider>
      ) : (
        <div className="grid h-full place-items-center text-secondary-ink">{problem ? <p className="max-w-sm text-center">{problem}</p> : null}</div>
      )}
      {desktop && <KeychainWait />}
      {desktop && !isOwnWindow() && <MacGoBack />}
      {desktop && <AppLockCover />}
      <Toaster />
    </TooltipProvider>
  )
}

/** Sign-in while the app asks for it (nothing signed in, Add Gateway, a sign-in that ended), the app otherwise. */
function Screen({ app }: { app: AppModel }) {
  useModel(app)
  const setups = useModel(gatewaySetups(app))
  if (isOwnWindow()) return <ChatWindow app={app} />
  const reload = () => void app.reload()
  const info = { ...app.info, gateways: app.gateways }
  // The Welcome when this server keeps no gateway, and in the demo with `?demo-welcome`.
  const welcomes = app.isDemo ? new URLSearchParams(window.location.search).has('demo-welcome') : app.showsConnect && app.gateways.length === 0 && app.returnGatewayId === null
  if (welcomes) return <FirstRunFlow app={app} info={info} onChange={reload} />
  if (app.showsConnect) {
    const ended = app.connect?.gatewayId ? app.gateways.find((gateway) => gateway.id === app.connect?.gatewayId) : undefined
    const adding = app.connect?.gatewayId === null && app.returnGatewayId !== null
    return (
      <ConnectView
        key={`${app.connect?.gatewayId ?? 'new'}:${app.connect?.problem ?? ''}:${setups.acceptedCount}`}
        info={info}
        onChange={reload}
        gateway={ended}
        notice={app.connect?.problem ?? null}
        adding={adding}
        onCancel={app.returnGatewayId ? () => app.cancelAddingGateway() : undefined}
        setup={ended ? null : setups.accepted}
        onSetupUsed={() => setups.used()}
        footer={
          <>
            <SetupScanButton app={app} />
            {/* Add Gateway: the machines the gateway it left lists. Its Nous sign-in isn't offered here. */}
            {adding && <CloudMachinesSection app={app} offersSignIn={false} />}
          </>
        }
      />
    )
  }
  return <Shell />
}
