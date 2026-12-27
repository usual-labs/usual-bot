import { useIsFocused } from '@react-navigation/native'
import { useEffect } from 'react'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { type GatewaySetup, gatewaySetups } from '@/model/setup/gatewaySetup'

/** A setup code you said yes to, for the screen on top: the address screen adds it, and the others open that one. */
export function useAccepted(take: (setup: GatewaySetup) => void) {
  const { accepted } = useModel(gatewaySetups(useApp()))
  const isFocused = useIsFocused()
  useEffect(() => {
    if (accepted && isFocused) take(accepted)
    // Once for each code: `take` is new with every drawing.
  }, [accepted, isFocused])
}
