/** What can't be drawn says so in its place: React Native ends the app at an error nothing catches (the web's `RowBoundary`). */
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { safeWords, watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { useTheme } from '../theme'

type What = 'message' | 'page' | 'call'

export class Boundary extends Component<{ what: What; children: ReactNode }, { failed: boolean; failures: number }> {
  override state = { failed: false, failures: 0 }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    const failures = this.state.failures + 1
    this.setState({ failures })
    // The app's own names for its views, innermost first.
    const where = [...(componentStack ?? '').matchAll(/^\s*at (\w+)/gm)].map((match) => match[1]).filter((name) => !/^(RCT)?View$/.test(name!))
    watch('problem.not_shown', { what: this.props.what, words: safeWords(error), where: where.slice(0, 5).join('/'), again: failures > 1 })
    // Once more by itself, for what was only passing.
    if (failures === 1) setTimeout(this.again, 50)
  }

  private readonly again = () => this.setState({ failed: false })

  override render() {
    const { what, children } = this.props
    if (!this.state.failed) return children
    return this.state.failures > 1 && what !== 'call' ? <NotShown what={what} again={this.again} /> : null
  }
}

function NotShown({ what, again }: { what: What; again: () => void }) {
  const theme = useTheme()
  if (what === 'message') return <Text style={[styles.message, { color: theme.secondary }]}>This message couldn’t be shown.</Text>
  return (
    <View style={styles.page}>
      <Text style={[styles.words, { color: theme.ink }]}>This page couldn’t be shown.</Text>
      <Button title="Try Again" onPress={again} />
    </View>
  )
}

const styles = StyleSheet.create({
  message: { fontSize: 13, paddingHorizontal: 4, paddingVertical: 6 },
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  words: { fontSize: 16, textAlign: 'center' }
})
