import { Component, type ReactNode } from 'react'

/**
 * One message that can't be drawn says so in its place, instead of taking the whole page down:
 * React unmounts everything above an error nothing catches.
 */
export class RowBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    console.error('[usual-bot] A message couldn’t be shown', error)
  }

  override render() {
    if (this.state.failed) return <p className="px-1 text-[12.5px] text-secondary-ink">This message couldn’t be shown.</p>
    return this.props.children
  }
}
