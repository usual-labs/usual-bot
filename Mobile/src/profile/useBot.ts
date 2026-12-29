import { useEffect, useState } from 'react'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** A Bot as the gateway has it now: a page that stays open mustn't keep the one it was opened with. */
export function useBot(gateway: GatewayModel, id: string): Contact | null {
  useModel(gateway)
  return gateway.contact(gateway.currentId(id))
}

export const isOnline = (gateway: GatewayModel) => gateway.linkState.kind === 'online'

/** The time, moving on every `everyMs`, for words such as "2 minutes left". */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}
