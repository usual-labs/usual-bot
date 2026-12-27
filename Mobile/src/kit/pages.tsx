/**
 * Pages and sheets without a route of their own each: a page is words for its top and what's on it,
 * given where it's opened. One opened from a sheet goes on in that sheet.
 */
import { StackActions, useNavigation } from '@react-navigation/native'
import { createNativeStackNavigator, type NativeStackNavigationOptions, type NativeStackNavigationProp, type NativeStackScreenProps } from '@react-navigation/native-stack'
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo } from 'react'
import { Pressable, Text } from 'react-native'
import { watch } from '@/model/watch/watch'
import { navigation } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export interface Page {
  title: string
  /** For the log: which page, without a Bot's name in it. */
  name: string
  render: (close: () => void) => ReactNode
  options?: NativeStackNavigationOptions
}

export type PageScreens = { Page: { id: number }; Sheet: { id: number; fits: boolean } }

const pages = new Map<number, Page>()
let next = 1

function keep(page: Page): number {
  const id = next++
  pages.set(id, page)
  return id
}

/** What's on `page`, over the rest: a sheet you swipe away. `fits` makes it as tall as what's in it. */
export function openSheet(page: Page, fits = false) {
  watch('sheet.opened', { name: page.name })
  // `navigate` from a sheet would only rename the one that's open.
  if (navigation.isReady()) navigation.dispatch(StackActions.push('Sheet', { id: keep(page), fits }))
}

/** A sheet something outside the screens opens. `closed` says it went, however it did; what's given back closes it. */
export function holdSheet({ render, ...page }: Page, closed: () => void): () => void {
  let close: (() => void) | null = null
  openSheet({
    ...page,
    render: (shut) => (
      <Held opened={() => (close = shut)} closed={closed}>
        {render(shut)}
      </Held>
    )
  })
  return () => close?.()
}

function Held({ opened, closed, children }: { opened: () => void; closed: () => void; children: ReactNode }) {
  useEffect(() => {
    opened()
    return closed
    // Once: both are the sheet's own.
  }, [])
  return children
}

export function usePages() {
  const here = useNavigation<NativeStackNavigationProp<PageScreens>>()
  return {
    push: (page: Page) => {
      watch('page.opened', { name: page.name })
      here.push('Page', { id: keep(page) })
    },
    close: () => here.goBack()
  }
}

/** Buttons at a page's top; call it from what's on the page, which drawing its top doesn't draw again. */
export function useBar(options: NativeStackNavigationOptions) {
  const here = useNavigation()
  useLayoutEffect(() => here.setOptions(options))
}

const Inside = createNativeStackNavigator<PageScreens>()
/** The sheet a page is in: its first page, and closing it. */
const InSheet = createContext<{ first: number; close: () => void } | null>(null)

export function SheetScreen({ route, navigation: here }: NativeStackScreenProps<PageScreens, 'Sheet'>) {
  const theme = useTheme()
  const sheet = useMemo(() => ({ first: route.params.id, close: () => here.goBack() }), [route.params.id, here])
  return (
    <InSheet.Provider value={sheet}>
      <Inside.Navigator screenOptions={{ headerShadowVisible: false, headerTransparent: true, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: theme.window } }}>
        <Inside.Screen name="Page" component={PageScreen} initialParams={{ id: route.params.id }} options={{ title: '' }} />
      </Inside.Navigator>
    </InSheet.Provider>
  )
}

export function PageScreen({ route, navigation: here }: NativeStackScreenProps<PageScreens, 'Page'>) {
  const page = pages.get(route.params.id)
  const sheet = useContext(InSheet)
  // The first page of a sheet closes it; the rest go back.
  const closes = sheet?.first === route.params.id ? sheet.close : null
  useLayoutEffect(() => {
    here.setOptions({ title: page?.title, ...(closes && { headerLeft: () => <BarButton symbol="xmark" label="Close" onPress={closes} /> }), ...page?.options })
  }, [here, page, closes])
  return page?.render(closes ?? (() => here.goBack())) ?? null
}

export function BarButton({ symbol, title, label, onPress, disabled = false, prominent = false }: { symbol?: string; title?: string; label?: string; onPress: () => void; disabled?: boolean; prominent?: boolean }) {
  const theme = useTheme()
  const color = disabled ? theme.secondary : theme.ink
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled }} style={{ minWidth: 36, minHeight: 36, paddingHorizontal: title ? 8 : 0, alignItems: 'center', justifyContent: 'center' }}>
      {symbol ? <Symbol name={symbol} size={20} color={color} /> : <Text style={{ color, fontSize: 17, fontWeight: prominent ? '600' : '400' }}>{title}</Text>}
    </Pressable>
  )
}
