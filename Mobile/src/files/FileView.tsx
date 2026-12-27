/** A file a message names, shown as what it is: a picture, sound with a player, video behind Play, or its name to open. */
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { useVideoPlayer, VideoView } from 'expo-video'
import Slider from '@react-native-community/slider'
import { useContext, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { shownFileName } from '@/model/chat/pastedText'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import { claimSound, onSoundClaimed } from '@/model/voice/sounds'
import { fileKind } from '@/features/files/fileKind'
import { fileName } from '@/features/thread/mediaSource'
import { useHold } from '../chat/hold'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { FileProblem, Picture } from './Picture'
import { Files, useFile } from './source'

/** `voice`: the reply asked for its sound as a voice message. `transcript`: what it says. */
export function FileView({ path, voice = false, transcript, name }: { path: string; voice?: boolean; transcript?: string; /** What to call it, when its path doesn't say. */ name?: string }) {
  const kind = fileKind(path)
  if (kind === 'image') return <Picture path={path} />
  if (kind === 'audio') return <Sound path={path} isVoice={voice || transcript !== undefined || isSpeechFile(path)} transcript={transcript} />
  if (kind === 'video') return <Video path={path} />
  return <FileTile path={path} name={name} />
}

/** A file's name: a tap gets it and shows it, or offers to share what the phone can't show. */
export function FileTile({ path, name = fileName(path) }: { path: string; name?: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  const theme = useTheme()
  const hold = useHold()
  const files = useContext(Files)
  // A long paste by what it is, not its made-up name.
  const shown = shownFileName(name)
  const canOpen = files !== null && !files.isDemo
  return (
    <Pressable
      {...hold}
      onPress={canOpen ? () => navigation.navigate('File', { path, gatewayId: files.gatewayId, profile: files.profile, sessionId: files.sessionId }) : undefined}
      accessibilityRole={canOpen ? 'button' : 'text'}
      style={({ pressed }) => [styles.tile, { borderColor: theme.border, backgroundColor: theme.floating, opacity: pressed && canOpen ? 0.7 : 1 }]}
    >
      <Symbol name={shown === name ? 'doc' : 'text.alignleft'} size={20} color={theme.secondary} />
      <View style={styles.words}>
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>
          {shown}
        </Text>
        <Text style={{ color: theme.secondary, fontSize: 13 }}>{files?.isDemo ? 'Not in the demo' : shown === name ? 'File' : 'Text'}</Text>
      </View>
    </Pressable>
  )
}

const speeds = [1, 1.5, 2]

function clock(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

let sounds = 0

/** A player: Play, where it's at, how fast, and what a voice memo says. It's got from the gateway when you first press Play. */
function Sound({ path, isVoice, transcript }: { path: string; isVoice: boolean; transcript?: string }) {
  const theme = useTheme()
  const hold = useHold()
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useFile(path, wanted)
  const uri = phase.kind === 'ready' ? phase.file.uri : null
  const player = useAudioPlayer(uri)
  const { playing, currentTime, duration, didJustFinish } = useAudioPlayerStatus(player)
  const [speed, setSpeed] = useState(1)
  const [showsWords, setShowsWords] = useState(false)
  const [owner] = useState(() => `sound ${++sounds}`)
  const play = () => {
    claimSound(owner)
    void setAudioModeAsync({ playsInSilentMode: true }).then(() => {
      player.setPlaybackRate(speed)
      player.play()
    })
  }
  useEffect(() => {
    // Asked for before it was here: it plays once it is.
    if (uri !== null) play()
    // Once for each file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri])
  useEffect(() => onSoundClaimed((other) => other !== owner && player.pause()), [player, owner])
  useEffect(() => {
    if (didJustFinish) void player.seekTo(0).then(() => player.pause())
  }, [didJustFinish, player])

  if (phase.kind === 'failed') return <FileProblem name={isVoice ? 'Voice memo' : fileName(path)} message={phase.message} retry={retry} />
  const what = isVoice ? 'voice memo' : fileName(path)
  return (
    <View style={[styles.sound, { backgroundColor: theme.selection }]}>
      <View style={styles.row}>
        <Pressable
          {...hold}
          onPress={() => (uri === null ? setWanted(true) : playing ? player.pause() : play())}
          accessibilityRole="button"
          accessibilityLabel={`${phase.kind === 'loading' ? 'Getting' : playing ? 'Pause' : 'Play'} ${what}`}
          hitSlop={8}
          style={[styles.play, { backgroundColor: theme.ink }]}
        >
          {phase.kind === 'loading' ? <ActivityIndicator size="small" color={theme.pane} /> : <Symbol name={playing ? 'pause.fill' : 'play.fill'} size={16} color={theme.pane} />}
        </Pressable>
        <Slider style={styles.slider} minimumValue={0} maximumValue={duration || 1} value={currentTime} disabled={uri === null} onSlidingComplete={(at) => void player.seekTo(at)} minimumTrackTintColor={theme.ink} maximumTrackTintColor={theme.border} accessibilityLabel={`Position in ${what}`} />
        <Text style={[styles.time, { color: theme.secondary }]}>{clock(playing || currentTime > 0 ? currentTime : duration)}</Text>
        <Pressable
          onPress={() => {
            const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]!
            setSpeed(next)
            player.setPlaybackRate(next)
          }}
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${speed}×`}
          hitSlop={10}
        >
          <Text style={{ color: theme.secondary, fontSize: 13, fontWeight: '600' }}>{speed}×</Text>
        </Pressable>
      </View>
      {!isVoice && (
        <Text style={{ color: theme.secondary, fontSize: 13 }} numberOfLines={1}>
          {fileName(path)}
        </Text>
      )}
      {transcript !== undefined && transcript !== '' && (
        <>
          <Pressable onPress={() => setShowsWords(!showsWords)} accessibilityRole="button" accessibilityState={{ expanded: showsWords }} hitSlop={8}>
            <Text style={{ color: theme.secondary, fontSize: 14, fontWeight: '500' }}>{showsWords ? 'Hide transcript' : 'Show transcript'}</Text>
          </Pressable>
          {showsWords && <Text style={{ color: theme.ink, fontSize: 15, lineHeight: 21 }}>{transcript}</Text>}
        </>
      )}
    </View>
  )
}

/** A video behind a Play button: it's got when you ask for it, then plays in the message. */
function Video({ path }: { path: string }) {
  const theme = useTheme()
  const hold = useHold()
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useFile(path, wanted)
  const name = fileName(path)
  if (phase.kind === 'failed') return <FileProblem name={name} message={phase.message} retry={retry} />
  if (phase.kind === 'ready') return <Playing uri={phase.file.uri} />
  return (
    <Pressable {...hold} onPress={() => setWanted(true)} accessibilityRole="button" accessibilityLabel={`Play video ${name}`} style={[styles.video, { backgroundColor: theme.selection }]}>
      {phase.kind === 'loading' ? <ActivityIndicator /> : <Symbol name="play.fill" size={30} color={theme.ink} />}
      <Text style={{ color: theme.secondary, fontSize: 13 }} numberOfLines={1}>
        {name}
      </Text>
    </Pressable>
  )
}

function Playing({ uri }: { uri: string }) {
  const [owner] = useState(() => `video ${++sounds}`)
  const player = useVideoPlayer(uri, (made) => {
    claimSound(owner)
    made.play()
  })
  useEffect(() => onSoundClaimed((other) => other !== owner && player.pause()), [player, owner])
  useEffect(() => {
    const listener = player.addListener('playingChange', ({ isPlaying }) => isPlaying && claimSound(owner))
    return () => listener.remove()
  }, [player, owner])
  return <VideoView player={player} style={styles.video} allowsPictureInPicture fullscreenOptions={{ enable: true }} />
}

const styles = StyleSheet.create({
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, maxWidth: 280 },
  words: { flexShrink: 1 },
  sound: { gap: 6, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, width: 290, maxWidth: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  play: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  slider: { flex: 1, height: 34 },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  video: { width: 290, maxWidth: '100%', height: 200, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 8 }
})
