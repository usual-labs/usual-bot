/**
 * What **+** opens, after Telegram's: your photos over half the screen, the camera at its top, and files a
 * tap away. Once something is ticked the tabs give way to the message itself, to send from here. Closing it
 * leaves what you ticked on the message box.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type Observable, useModel } from '@/model/observable'
import { native, PhotoGrid } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { BarButton, openSheet, useBar } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import type { Source } from './attach'
import { attached } from './attached'
import { buttonSize, RoundButton } from './BoxButtons'
import type { BoxText } from './boxText'
import { mostPhotos, photoPicks } from './photoPicks'
import { type VideoRoom, videos } from './preparing'

export interface Attaching {
  words: BoxText
  room: VideoRoom
  /** Changes as the chat does. */
  model: Observable
  accent: string
  placeholder: string
  /** `false` when nothing came of it. */
  add: (from: Source) => Promise<boolean>
  now: () => { canSend: boolean; /** Send waits for the reply to end. */ isQueueing: boolean; send: () => void }
}

export function openAttachSheet(given: Attaching) {
  openSheet({ title: 'Attach', name: 'attach', isHalf: true, render: (close) => <AttachSheet {...given} close={close} /> })
}

type Tab = 'photos' | 'files'

/** What the dock takes from the end of the photos. */
const dockHeight = 76

function AttachSheet({ words, room, model, accent, placeholder, add, now, close }: Attaching & { close: () => void }) {
  const theme = useTheme()
  const top = useHeaderHeight()
  const { bottom } = useSafeAreaInsets()
  const [tab, setTab] = useState<Tab>(PhotoGrid ? 'photos' : 'files')
  const [opened] = useState(() => photoPicks.of(room.chat))
  const [ticked, setTicked] = useState<string[]>(opened)
  useModel(model)
  useModel(words.model)
  useModel(attached)
  useModel(videos)
  useModel(photoPicks)
  const [canScan, setCanScan] = useState(false)
  useEffect(() => void native?.canScanDocuments().then(setCanScan), [])

  const chosen = photoPicks.of(room.chat)
  const { canSend, isQueueing } = now()
  const isReady = canSend && !photoPicks.isLoading(room.chat) && videos.of(room.chat).length === 0
  const problem = videos.problem(room.chat)
  const from = (source: Source) => void add(source).then((isAdded) => isAdded && close())
  useBar({ headerRight: () => <BarButton symbol="camera" label="Camera" onPress={() => from('camera')} /> })

  return (
    <View style={styles.page}>
      {tab === 'photos' && PhotoGrid ? (
        <PhotoGrid
          style={[styles.photos, { marginTop: top }]}
          limit={mostPhotos}
          chosen={opened}
          gone={ticked.filter((id) => !chosen.includes(id))}
          onChoose={({ nativeEvent: { photos } }) => {
            photoPicks.choose(room, photos)
            setTicked(photos.map(({ id }) => id))
          }}
        />
      ) : (
        // iOS moves a page's first scroll view under its header by itself, not one that takes the photos' place.
        <PageScroll contentInsetAdjustmentBehavior="never" style={{ marginTop: top }}>
          <Group>
            <Row label="Choose from Files" symbol="folder" onPress={() => from('files')} />
            {canScan && <Row label="Scan Document" symbol="doc.viewfinder" onPress={() => from('scan')} />}
            <Row label="Paste a Picture" symbol="doc.on.clipboard" onPress={() => from('paste')} />
          </Group>
        </PageScroll>
      )}
      <KeyboardStickyView style={styles.dock} pointerEvents="box-none">
        <View style={{ paddingBottom: Math.max(bottom, 12), gap: 8, alignItems: 'center' }} pointerEvents="box-none">
          {problem !== null && <Text style={[styles.problem, { color: theme.danger, backgroundColor: theme.floating }]}>{problem}</Text>}
          <GlassView isInteractive style={[styles.glass, chosen.length > 0 && styles.wide, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]}>
            {chosen.length > 0 ? (
              <>
                <TextInput value={words.read()} onChangeText={words.write} placeholder={placeholder} placeholderTextColor={theme.secondary} accessibilityLabel="Message" multiline style={[styles.words, { color: theme.ink }]} />
                <View style={styles.send}>
                  <RoundButton
                    symbol={isQueueing ? 'text.append' : 'arrow.up'}
                    label={`${isQueueing ? 'Queue' : 'Send'} with ${chosen.length} ${chosen.length === 1 ? 'photo' : 'photos'}`}
                    hint={isQueueing ? 'Sends it when this reply ends' : undefined}
                    fill={accent}
                    disabled={!isReady}
                    onPress={() => {
                      if (!isReady) return
                      close()
                      now().send()
                    }}
                  />
                </View>
              </>
            ) : (
              <>
                <TabButton symbol="photo.on.rectangle" title="Photos" isOn={tab === 'photos'} onPress={() => setTab('photos')} />
                <TabButton symbol="doc" title="File" isOn={tab === 'files'} onPress={() => setTab('files')} />
              </>
            )}
          </GlassView>
        </View>
      </KeyboardStickyView>
    </View>
  )
}

function TabButton({ symbol, title, isOn, onPress }: { symbol: string; title: string; isOn: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: isOn }} style={[styles.tab, isOn && { backgroundColor: theme.chip }]}>
      <Symbol name={symbol} size={20} color={isOn ? theme.ink : theme.secondary} />
      <Text style={{ color: isOn ? theme.ink : theme.secondary, fontSize: 11, fontWeight: '600' }} maxFontSizeMultiplier={1.3}>
        {title}
      </Text>
    </PlainButton>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  photos: { flex: 1 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: dockHeight },
  glass: { flexDirection: 'row', borderRadius: 28, borderCurve: 'continuous', overflow: 'hidden', padding: 4 },
  wide: { alignSelf: 'stretch', marginHorizontal: 12 },
  tab: { width: 84, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 2 },
  words: { flex: 1, fontSize: 18, lineHeight: 22, maxHeight: 5 * 22 + 24, minHeight: 46, paddingTop: 12, paddingBottom: 12, paddingLeft: 14, paddingRight: 8 },
  send: { alignSelf: 'flex-end', width: buttonSize, height: buttonSize, margin: 6 },
  problem: { marginHorizontal: 12, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, fontSize: 13, lineHeight: 18 }
})
