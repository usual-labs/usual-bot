import { useCallback, useEffect, useState } from 'react'
import type { AppInfo } from '@shared/api'
import { api, ApiFailure } from '@/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConnectView } from '@/features/connect/ConnectView'
import { Shell } from '@/features/shell/Shell'

/**
 * Loads what the server knows (gateways, build, update), then shows sign-in until a gateway is
 * signed in, and the app after that. Demo mode (`USUALBOT_DEMO=1`) never connects.
 */
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setInfo(await api.app())
      setProblem(null)
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.message : 'Can’t reach the Usual Bot server.')
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  let content: React.ReactNode
  if (!info) {
    content = (
      <div className="grid h-full place-items-center text-secondary-ink">
        {problem ? <p className="max-w-sm text-center">{problem}</p> : null}
      </div>
    )
  } else if (!info.demo && !info.gateways.some((gateway) => gateway.signedIn)) {
    content = <ConnectView info={info} onChange={reload} />
  } else {
    content = <Shell info={info} onChange={reload} />
  }

  return (
    <TooltipProvider delayDuration={500}>
      {content}
      <Toaster />
    </TooltipProvider>
  )
}
