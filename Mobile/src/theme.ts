import { useColorScheme } from 'react-native'

/** The same colours as Web/src/styles.css and UsualUI's Theme.swift. */
export const lightTheme = {
  window: '#f5f5f5',
  pane: '#ffffff',
  bubble: '#f0f0f0',
  floating: '#ffffff',
  ink: '#111111',
  secondary: '#5c5c5c',
  codeFill: '#fafafa',
  codeInk: '#4d4d4d',
  /** Behind code among words, and between a table's rows. */
  codeChip: 'rgba(17, 17, 17, 0.05)',
  line: 'rgba(0, 0, 0, 0.1)',
  /** A quote on the message box, whose glass takes the colour behind it (`Theme.cardOnGlass`). */
  chip: 'rgba(17, 17, 17, 0.07)',
  userBubble: '#1c1c1c',
  userInk: '#ffffff',
  border: '#e6e6e6',
  needsYouFill: '#fff1d6',
  needsYouInk: '#8a5300',
  accent: '#1f5fd6',
  danger: '#b42318',
  online: '#1fa971',
  /** How many things are worth doing on the gateway, in black on it. */
  worthDoing: '#e09b00',
  /** Under white words: the way back to a call, and End. */
  call: '#0f7a4f',
  callEnd: '#b42318',
  /** A group of rows on a settings page, which is `window`. */
  group: '#ffffff',
  selection: '#ebebeb',
  /** The NEW line, the unread pill and a swipe to Read. */
  newLine: '#1f5fd6',
  snooze: '#5856d6',
  pin: '#c93400',
  /** What a jump went to, and what Find matched. */
  foundFill: '#fff3bf',
  foundBorder: '#f2c94c',
  /** Find's phrase: in the message shown, with its own ink, and in the others. */
  findCurrent: '#ffc21a',
  findInk: '#111111',
  findMatch: 'rgba(255, 194, 26, 0.35)',
  /** A merged pull request or a done issue, and one in progress. */
  merged: '#8250df',
  openLink: '#1a7f37',
  inProgress: '#e09b00'
}
export const darkTheme: typeof lightTheme = {
  window: '#101010',
  pane: '#141414',
  bubble: '#202020',
  floating: '#2c2c2c',
  ink: '#f0f0f0',
  secondary: '#9e9e9e',
  codeFill: '#1a1a1a',
  codeInk: '#a8a8a8',
  codeChip: 'rgba(240, 240, 240, 0.05)',
  line: 'rgba(255, 255, 255, 0.1)',
  chip: 'rgba(240, 240, 240, 0.1)',
  userBubble: '#3a3a3a',
  userInk: '#ffffff',
  border: '#2e2e2e',
  needsYouFill: '#3a2a0a',
  needsYouInk: '#f5c36b',
  accent: '#5b95f5',
  danger: '#f97066',
  online: '#1fa971',
  worthDoing: '#f5c36b',
  call: '#0f7a4f',
  callEnd: '#b42318',
  group: '#1c1c1c',
  selection: '#2a2a2a',
  newLine: '#5b95f5',
  snooze: '#7d7aff',
  pin: '#ff9230',
  foundFill: '#3d3410',
  foundBorder: '#8a7320',
  findCurrent: '#f5c542',
  findInk: '#111111',
  findMatch: 'rgba(245, 197, 66, 0.18)',
  merged: '#a371f7',
  openLink: '#1fa971',
  inProgress: '#f5c36b'
}

export type Theme = typeof lightTheme

/** The one of a colour's two shades that reads on this theme. */
export const inkOf = (color: { light: string; dark: string }, theme: Theme): string => (theme === darkTheme ? color.dark : color.light)

export const colors = (dark: boolean): Theme => (dark ? darkTheme : lightTheme)

export function useTheme(): Theme {
  return colors(useColorScheme() === 'dark')
}
