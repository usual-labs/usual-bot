import type { MarkdownStyle } from 'react-native-enriched-markdown'
import type { Theme } from '../theme'

/** Every colour, since the view's own are for a light page (`test/markdown.test.ts`). */
export function markdownStyle(theme: Theme): MarkdownStyle {
  const text = { fontSize: 17, lineHeight: 23, color: theme.ink, marginTop: 0, marginBottom: 8 }
  const heading = { ...text, fontWeight: '600' }
  return {
    paragraph: text,
    h1: { ...heading, fontSize: 22, lineHeight: 28 },
    h2: { ...heading, fontSize: 20, lineHeight: 26 },
    h3: heading,
    h4: heading,
    h5: heading,
    h6: { ...heading, color: theme.secondary },
    list: { ...text, bulletColor: theme.secondary, markerColor: theme.secondary },
    blockquote: { ...text, color: theme.secondary, borderColor: theme.border, backgroundColor: 'transparent' },
    link: { color: theme.accent, underline: false },
    code: { fontSize: 15, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border },
    codeBlock: { fontSize: 14, lineHeight: 20, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, syntaxColors: codeColors(theme) },
    table: { fontSize: 15, color: theme.ink, borderColor: theme.border, headerBackgroundColor: theme.codeFill, headerTextColor: theme.ink, rowEvenBackgroundColor: 'transparent', rowOddBackgroundColor: 'transparent', borderRadius: 12, marginBottom: 8 },
    taskList: { checkedColor: theme.accent, borderColor: theme.secondary, checkmarkColor: '#ffffff', checkedTextColor: theme.secondary },
    math: { color: theme.ink, backgroundColor: 'transparent', marginBottom: 8 },
    inlineMath: { color: theme.ink },
    strikethrough: { color: theme.secondary },
    underline: { color: theme.ink },
    highlight: { color: theme.needsYouInk, backgroundColor: theme.needsYouFill },
    spoiler: { color: theme.secondary },
    thematicBreak: { color: theme.border, marginTop: 12, marginBottom: 16 }
  }
}

/** The web's colours for code (`.thread-code` in thread.css). */
function codeColors(theme: Theme): NonNullable<MarkdownStyle['codeBlock']>['syntaxColors'] {
  const { accent, online, secondary, needsYouInk, ink } = theme
  return { keyword: accent, tag: accent, attribute: accent, string: online, number: needsYouInk, constant: needsYouInk, type: needsYouInk, comment: secondary, punctuation: secondary, operator: secondary, function: ink, property: ink, variable: ink, embedded: ink }
}
