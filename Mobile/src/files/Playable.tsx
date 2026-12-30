/** Sound and video in a message, as the SwiftUI app shows them: got when they come on screen, so a memo has its wave and a video its first picture before you play it. */
import Slider from '@react-native-community/slider'
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import type { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import { memo, type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from 'react-native'
import { fileName } from '@/features/thread/mediaSource'
import { claimSound, onSoundClaimed } from '@/model/voice/sounds'
import { native } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { useHold } from '../chat/hold'
import { Menu } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { useFile } from './source'

const speeds = [1, 1.5, 2]
/** How many parts of a sound are measured, and how many bars that comes to on screen. */
const measured = 64
const bars = 46
const cannotPlay = 'Usual Bot can’t play this file. Share it to open it elsewhere.'

interface SoundLook {
  seconds: number
  levels: number[]
}
interface VideoLook {
  seconds: number
  width: number
  height: number
  picture?: string
}

/** What each looks like, by its file, so one scrolled back to has it at once. `null`: this iPhone can't play it. */
const looks = new Map<string, SoundLook | VideoLook | null>()

function useLook<Look extends SoundLook | VideoLook>(uri: string | null, read: (uri: string) => Promise<Look | null> | undefined, plain: Look): Look | null | undefined {
  const [look, setLook] = useState<Look | null | undefined>(uri === null ? undefined : (looks.get(uri) as Look | null | undefined))
  useEffect(() => {
    if (uri === null) return setLook(undefined)
    if (looks.has(uri)) return setLook(looks.get(uri) as Look | null)
    let left = false
    void Promise.resolve(read(uri) ?? plain)
      .catch(() => plain)
      .then((found) => {
        looks.set(uri, found)
        if (!left) setLook(found)
      })
    return () => {
      left = true
    }
    // The file is what it's read from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri])
  return look
}

export function clock(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const [hours, minutes] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60)]
  return `${hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}` : minutes}:${String(whole % 60).padStart(2, '0')}`
}

let owners = 0

/** A voice memo is Play, its wave, time and speed, and what it says when Hermes sent the words; another sound has its name over it. */
export function Sound({ path, isVoice, transcript }: { path: string; isVoice: boolean; transcript?: string }) {
  const theme = useTheme()
  const hold = useHold()
  const { phase, retry } = useFile(path, true)
  const uri = phase.kind === 'ready' ? phase.file.uri : null
  const look = useLook<SoundLook>(uri, (file) => native?.soundOf?.(file, measured), { seconds: 0, levels: [] })
  const player = useAudioPlayer(look ? uri : null)
  const { playing, currentTime, duration, didJustFinish } = useAudioPlayerStatus(player)
  const [speed, setSpeed] = useState(1)
  const [showsWords, setShowsWords] = useState(false)
  const [owner] = useState(() => `sound ${++owners}`)
  const length = look?.seconds || duration || 0
  const isUnplayable = look === null
  const problem = phase.kind === 'failed' ? phase.message : isUnplayable ? cannotPlay : null
  const name = isVoice ? 'voice memo' : fileName(path)
  const play = () => {
    claimSound(owner)
    void setAudioModeAsync({ playsInSilentMode: true }).then(() => {
      player.setPlaybackRate(speed)
      player.play()
    })
  }
  useEffect(() => onSoundClaimed((other) => other !== owner && player.pause()), [player, owner])
  useEffect(() => {
    if (didJustFinish) void player.seekTo(0).then(() => player.pause())
  }, [didJustFinish, player])
  const seek = (at: number) => void player.seekTo(at * length).then(() => !playing && play())
  const isReady = Boolean(look)
  const shown = playing || currentTime > 0 ? currentTime : length
  return (
    <View style={styles.sound}>
      {!isVoice && <Name path={path} file={phase.kind === 'ready' ? phase.file : null} symbol="waveform" />}
      <View style={styles.row}>
        <PlainButton {...hold} onPress={() => (phase.kind === 'failed' ? retry() : playing ? player.pause() : play())} disabled={phase.kind !== 'failed' && !isReady} accessibilityRole="button" accessibilityLabel={phase.kind === 'failed' ? 'Try Again' : isUnplayable ? `Can’t play ${name}` : !isReady ? `Getting ${name}` : `${playing ? 'Pause' : 'Play'} ${name}`} hitSlop={8} style={[styles.play, { backgroundColor: theme.ink }]}>
          {phase.kind === 'failed' ? <Symbol name="arrow.clockwise" size={15} color={theme.pane} /> : isUnplayable ? <Symbol name="speaker.slash.fill" size={15} color={theme.pane} /> : !isReady ? <ActivityIndicator size="small" color={theme.pane} /> : <Symbol name={playing ? 'pause.fill' : 'play.fill'} size={15} color={theme.pane} />}
        </PlainButton>
        <View style={styles.along}>
          <Wave levels={look?.levels ?? none} progress={length > 0 && (playing || currentTime > 0) ? Math.min(1, currentTime / length) : 0} label={`Position in ${name}`} spoken={`${clock(currentTime)} of ${clock(length)}`} disabled={!isReady} seek={seek} />
          <View style={styles.under}>
            <Text style={[styles.time, { color: theme.secondary }]}>{isReady ? clock(shown) : '–:––'}</Text>
            <PlainButton
              onPress={() => {
                const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]!
                setSpeed(next)
                player.setPlaybackRate(next)
              }}
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${speed}×`}
              hitSlop={10}
              style={[styles.speed, { borderColor: theme.border }]}
            >
              <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{speed}×</Text>
            </PlainButton>
          </View>
        </View>
      </View>
      {problem && <Text style={[styles.problem, { color: theme.secondary }]}>{problem}</Text>}
      {transcript !== undefined && transcript !== '' && (
        <>
          <PlainButton onPress={() => setShowsWords(!showsWords)} accessibilityRole="button" accessibilityState={{ expanded: showsWords }} hitSlop={8}>
            <Text style={{ color: theme.secondary, fontSize: 14, fontWeight: '500' }}>{showsWords ? 'Hide Transcript' : 'Show Transcript'}</Text>
          </PlainButton>
          {showsWords && (
            <Text selectable style={{ color: theme.ink, fontSize: 15, lineHeight: 21 }}>
              {transcript}
            </Text>
          )}
        </>
      )}
    </View>
  )
}

const none: number[] = []

/** Bars for how loud each part is, filled as far as it's played. A clear slider over them moves through it. */
function Wave({ levels, progress, label, spoken, disabled, seek }: { levels: number[]; progress: number; label: string; spoken: string; disabled: boolean; seek: (at: number) => void }) {
  const theme = useTheme()
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? progress
  return (
    <View style={styles.wave}>
      <Bars levels={levels} color={`${theme.secondary}59`} />
      <View style={[styles.played, { width: `${at * 100}%` }]}>
        <Bars levels={levels} color={theme.ink} />
      </View>
      <Slider style={styles.slider} minimumValue={0} maximumValue={1} value={at} disabled={disabled} tapToSeek onValueChange={(value) => drag !== null && setDrag(value)} onSlidingStart={setDrag} onSlidingComplete={(value) => (setDrag(null), seek(value))} minimumTrackTintColor="transparent" maximumTrackTintColor="transparent" thumbTintColor="transparent" accessibilityLabel={label} accessibilityValue={{ text: spoken }} />
    </View>
  )
}

const waveWidth = bars * 4 - 2

const Bars = memo(function Bars({ levels, color }: { levels: number[]; color: string }) {
  return (
    <View style={styles.bars} pointerEvents="none">
      {Array.from({ length: bars }, (_, index) => {
        // Without levels (a kind that can't be read), a flat line.
        const level = levels.length === 0 ? 0.15 : Math.max(0.12, levels[Math.min(levels.length - 1, Math.floor((index * levels.length) / bars))]!)
        return <View key={index} style={{ width: 2, height: Math.max(3, 26 * level), borderRadius: 1, backgroundColor: color }} />
      })}
    </View>
  )
})

/** A video's first picture with its length, then the video in its place with iOS's own controls once you press Play. */
export function Video({ path }: { path: string }) {
  const theme = useTheme()
  const hold = useHold()
  const { phase, retry } = useFile(path, true)
  const file = phase.kind === 'ready' ? phase.file : null
  const look = useLook<VideoLook>(file?.uri ?? null, (uri) => native?.videoOf?.(uri), { seconds: 0, width: 16, height: 9 })
  const [plays, setPlays] = useState(false)
  const name = fileName(path)
  const problem = phase.kind === 'failed' ? phase.message : look === null ? cannotPlay : null
  const size = look ? fitted(look) : { width: 280, height: 158 }
  const box = [styles.video, { width: size.width, aspectRatio: size.width / size.height, borderColor: theme.border, backgroundColor: theme.selection }]
  return (
    <View style={styles.film}>
      {plays && file ? (
        <Playing uri={file.uri} style={box} />
      ) : (
        <Pressable {...hold} onPress={() => (phase.kind === 'failed' ? retry() : setPlays(true))} disabled={phase.kind !== 'failed' && !look} accessibilityRole="button" accessibilityLabel={problem ? `Video ${name}` : look ? `Play video ${name}, ${clock(look.seconds)}` : `Getting video ${name}`} style={box}>
          {problem ? (
            <Symbol name="video.slash" size={24} color={theme.secondary} />
          ) : !look ? (
            <ActivityIndicator />
          ) : (
            <>
              {look.picture && <Image source={look.picture} contentFit="contain" style={[StyleSheet.absoluteFill, styles.dark]} accessible={false} />}
              <View style={styles.start}>
                <Symbol name="play.fill" size={22} color="#ffffff" />
              </View>
              {look.seconds > 0 && <Text style={styles.length}>{clock(look.seconds)}</Text>}
            </>
          )}
        </Pressable>
      )}
      <Name path={path} file={file} />
      {problem && <Text style={[styles.problem, { color: theme.secondary }]}>{problem}</Text>}
    </View>
  )
}

/** Its own shape, within what a message has room for. */
function fitted({ width, height }: { width: number; height: number }) {
  const scale = Math.min(300 / width, 360 / height)
  return { width: width * scale, height: height * scale }
}

function Playing({ uri, style }: { uri: string; style: object }) {
  const [owner] = useState(() => `video ${++owners}`)
  const player = useVideoPlayer(uri, (made) => {
    claimSound(owner)
    made.play()
  })
  useEffect(() => onSoundClaimed((other) => other !== owner && player.pause()), [player, owner])
  useEffect(() => {
    const listener = player.addListener('playingChange', ({ isPlaying }) => isPlaying && claimSound(owner))
    return () => listener.remove()
  }, [player, owner])
  return <VideoView player={player} style={style} allowsPictureInPicture fullscreenOptions={{ enable: true }} />
}

/** What the file is called, and a way to send it on. */
function Name({ path, file, symbol }: { path: string; file: File | null; symbol?: string }): ReactNode {
  const theme = useTheme()
  const name = fileName(path)
  return (
    <View style={styles.name}>
      {symbol && <Symbol name={symbol} size={14} color={theme.secondary} />}
      <Text style={{ flexShrink: 1, color: theme.secondary, fontSize: 13, fontWeight: '500' }} numberOfLines={1} ellipsizeMode="middle">
        {name}
      </Text>
      {file && (
        <Menu entries={[{ kind: 'item', label: 'Share', icon: icon('square.and.arrow.up'), onSelect: () => void Share.share({ url: file.uri }) }]} label={`Share ${name}`}>
          <View style={styles.more}>
            <Symbol name="ellipsis" size={15} color={theme.secondary} />
          </View>
        </Menu>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  sound: { gap: 8, width: 44 + 10 + waveWidth, maxWidth: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  play: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  along: { gap: 4, width: waveWidth },
  wave: { height: 26 },
  bars: { position: 'absolute', left: 0, top: 0, bottom: 0, width: waveWidth, flexDirection: 'row', alignItems: 'center', gap: 2 },
  played: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  slider: { ...StyleSheet.absoluteFill, top: -7, bottom: -7 },
  under: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  speed: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1 },
  problem: { fontSize: 13, lineHeight: 18 },
  film: { gap: 6 },
  video: { maxWidth: '100%', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dark: { backgroundColor: '#000000' },
  start: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  length: { position: 'absolute', right: 8, bottom: 8, color: '#ffffff', fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'], backgroundColor: 'rgba(0, 0, 0, 0.6)', borderRadius: 10, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 3 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  more: { width: 26, height: 22, alignItems: 'center', justifyContent: 'center' }
})
