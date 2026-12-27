/** A sheet that makes or changes something: its button at the top right, held open while that's under way. */
import { type ReactNode } from 'react'
import { ActivityIndicator } from 'react-native'
import { BarButton, useBar } from './pages'
import { Foot, PageScroll } from './rows'

export interface FormAction {
  title: string
  isEnabled: boolean
  run: () => void
}

export function Form({ action, isBusy = false, problem, children }: { action: FormAction | null; isBusy?: boolean; problem?: string | null; children: ReactNode }) {
  useBar({
    gestureEnabled: !isBusy,
    headerRight: () => (isBusy ? <ActivityIndicator style={{ marginHorizontal: 12 }} /> : action && <BarButton title={action.title} prominent disabled={!action.isEnabled} onPress={action.run} />)
  })
  return (
    <PageScroll>
      {children}
      {problem && <Foot tone="danger">{problem}</Foot>}
    </PageScroll>
  )
}
