/** Says it while the app updates the gateway's plugin by itself, as Bots stop answering for a moment, and once it's done (`keepPlugin.ts`). */
import { useEffect } from 'react'
import { toast } from 'sonner'
import { keptPluginWords } from '@/model/checkup/keepPlugin'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

const id = 'kept-plugin'

export function KeptPluginNote({ gateway }: { gateway: GatewayModel }) {
  const keeping = useModel(gateway.plugin).keeping?.kind
  useEffect(() => {
    if (keeping === 'updating') toast.loading(keptPluginWords.updating, { id, description: 'Bots answer again in a moment.', duration: Infinity })
    else if (keeping === 'done') toast.success(keptPluginWords.done, { id, description: undefined, duration: 6_000 })
    // It failed or was put off: the plugin's row in Settings says why.
    else if (!keeping) toast.dismiss(id)
  }, [keeping])
  return null
}
