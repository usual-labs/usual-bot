/** A ```mermaid block, drawn. Its code shows until it's drawn, and for good if it can't be. */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { mermaidScript, renderedFrameHTML, renderedFramePolicy, renderedSandbox, type RenderInit, reportedHeight } from '@shared/renderedFrame'
import { watch } from '@/model/watch/watch'
import { darkTheme, useTheme } from '../theme'
import { FrameView, themeCSS } from './FrameView'
import { CodeFrame } from './JSONBlock'

/** Drawn heights, by appearance and source: one scrolled back to holds its place while it's drawn again. */
const heights = new Map<string, number>()

export function Diagram({ source }: { source: string }) {
  const theme = useTheme()
  const isDark = theme === darkTheme
  const key = `${isDark ? 'dark' : 'light'} ${source}`
  const [height, setHeight] = useState(heights.get(key) ?? null)
  const [hasFailed, setHasFailed] = useState(false)
  const [showsCode, setShowsCode] = useState(false)
  const init: RenderInit = { type: 'usualbot:render', source, dark: isDark, css: themeCSS(theme) }
  const isDrawn = height !== null && !hasFailed && !showsCode
  return (
    <View>
      {!isDrawn && (
        <CodeFrame title="mermaid" code={source} other={height !== null && !hasFailed ? { title: 'Show Diagram', run: () => setShowsCode(false) } : undefined}>
          <Text style={[styles.code, { color: theme.ink }]}>{source.trimEnd()}</Text>
        </CodeFrame>
      )}
      {!hasFailed && !showsCode && (
        <View style={{ height: height ?? 1, opacity: height === null ? 0 : 1 }}>
          <FrameView
            key={key}
            html={renderedFrameHTML}
            policy={renderedFramePolicy}
            sandbox={renderedSandbox}
            init={init}
            label="Diagram"
            hear={(message) => {
              const report = reportedHeight(message)
              if (report === null) return
              if (report === 'failed') {
                watch('problem.diagram', { from: new URL(mermaidScript).hostname })
                return setHasFailed(true)
              }
              heights.set(key, report)
              setHeight(report)
            }}
          />
        </View>
      )}
      {isDrawn && (
        <Text onPress={() => setShowsCode(true)} accessibilityRole="button" style={{ color: theme.secondary, fontSize: 13, fontWeight: '500', paddingVertical: 6 }}>
          Show Code
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({ code: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 19 } })
