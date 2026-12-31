/** Says it while the app updates the gateway's plugin by itself, as Bots stop answering for a moment, and once it's done (`keepPlugin.ts`). */
import { useEffect } from 'react'
import { toast } from 'sonner'
import { Her } from '@/features/updating/Her'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { keptPluginWords } from '@/model/checkup/keepPlugin'
import { updateSteps, updateWait } from '@/model/checkup/updateWait'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

const id = 'kept-plugin'

export function KeptPluginNote({ gateway }: { gateway: GatewayModel }) {
  // The update screen says it while it's up.
  const isSaid = useModel(updateWait).isOpen
  const kind = useModel(gateway.plugin).keeping?.kind
  const keeping = isSaid ? undefined : kind
  const isRestarting = useModel(gatewayCheckup(gateway)).isRestarting
  useEffect(() => {
    if (keeping === 'updating') toast.loading(keptPluginWords.updating, { id, icon: <Her scene={updateSteps[isRestarting ? 'restarting' : 'updating'].scene} size={32} className="-ml-2" />, description: updateSteps.updating.line, duration: Infinity })
    else if (keeping === 'done') toast.success(keptPluginWords.done, { id, icon: undefined, description: undefined, duration: 6_000 })
    // It failed or was put off: the plugin's row in Settings says why.
    else if (!keeping) toast.dismiss(id)
  }, [keeping, isRestarting])
  return null
}
