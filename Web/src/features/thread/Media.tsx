/**
 * Port of UsualUI/Thread/Media.swift (`MediaView`, `ReplyImage`, `MediaFile`), AudioMessage.swift,
 * VideoMessage.swift and PlayableMedia.swift: a file a message delivers, shown as what it is. An
 * image in the message, audio as a player (a voice memo with its transcript), video behind a play
 * button, and anything else as a tile that opens in the file viewer.
 */
import { Download, FileText, LoaderCircle, Pause, Play, RotateCw, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fileKind } from '@/features/files/fileKind'
import { pictureSize } from '@/model/chat/picturePile'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import { playTime, spokenPlayTime } from '@/lib/playTime'
import { cn } from '@/lib/utils'
import { useChatPicture } from '@/features/thread/chatPicture'
import { fileName, openMedia, startedPlaying, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'

/** A file on the gateway a message delivered. `voice`: the reply asked for its audio as a voice message; `transcript`: what it says. */
export function MediaView({ path, voice = false, transcript }: { path: string; voice?: boolean; transcript?: string }) {
  const kind = fileKind(path)
  if (kind === 'image') return <ReplyImage path={path} />
  if (kind === 'audio') return <AudioMessage path={path} isVoice={voice || transcript !== undefined || isSpeechFile(path)} transcript={transcript} />
  if (kind === 'video') return <VideoMessage path={path} />
  return <MediaFile path={path} />
}

function ReplyImage({ path }: { path: string }) {
  const source = useMediaSource()
  const { phase, retry, pixels, loaded } = useChatPicture(path)
  const [broken, setBroken] = useState(false)
  const name = fileName(path)
  if (phase.kind === 'failed') return <MediaProblem name={name} message={phase.message} retry={retry} />
  // Its place keeps one size until the picture's own is known, so what's around it moves once at most.
  const size = pictureSize(pixels)
  const isShown = phase.kind === 'ready' && (pixels !== null || broken)
  return (
    <button
      type="button"
      aria-label={`Image ${name}`}
      title={`Open ${name}`}
      onClick={() => openMedia(source, { name, path })}
      className="relative block max-w-full cursor-zoom-in overflow-hidden rounded-[14px] border border-border bg-bubble outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      // Its border is around the picture, not over it.
      style={{ width: size.width + 2, aspectRatio: `${size.width + 2} / ${size.height + 2}` }}
    >
      {phase.kind === 'ready' && (
        <img src={phase.url} alt={name} onLoad={(event) => loaded(event.currentTarget)} onError={() => setBroken(true)} className={cn('absolute inset-0 size-full object-cover', !isShown && 'invisible')} />
      )}
      {!isShown && (
        <span className="absolute inset-0 flex items-center justify-center" role="status" aria-label={`Getting ${name}`}>
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </span>
      )}
    </button>
  )
}

function MediaProblem({ name, message, retry }: { name: string; message: string; retry: () => void }) {
  return (
    <div className="flex max-w-[420px] items-start gap-2.5 rounded-[12px] border border-border bg-code-fill p-3">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-[13px] font-semibold text-ink">{name}</span>
        <span className="text-[12.5px] text-secondary-ink">{message}</span>
        <button type="button" onClick={retry} className="mt-1 flex w-fit cursor-pointer items-center gap-1 text-[12.5px] font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <RotateCw className="size-3" aria-hidden="true" /> Try Again
        </button>
      </div>
    </div>
  )
}

const speeds = [1, 1.5, 2]

/** A player in the message: play, where it's at, how fast, and for a voice memo what it says. Fetched when you first press play. */
function AudioMessage({ path, isVoice, transcript }: { path: string; isVoice: boolean; transcript?: string }) {
  const name = fileName(path)
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useGatewayFile(path, wanted)
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [showsTranscript, setShowsTranscript] = useState(false)

  useEffect(() => {
    // Asked for before it had loaded: it plays once it has.
    if (phase.kind === 'ready' && wanted && audio.current && audio.current.paused && audio.current.currentTime === 0) void audio.current.play().catch(() => undefined)
  }, [phase, wanted])

  const toggle = () => {
    if (phase.kind === 'failed') {
      retry()
      return
    }
    if (!wanted) {
      setWanted(true)
      return
    }
    const element = audio.current
    if (!element) return
    if (element.paused) void element.play().catch(() => undefined)
    else element.pause()
  }
  const label =
    phase.kind === 'loading'
      ? isVoice
        ? 'Preparing voice memo'
        : `Getting ${name}`
      : phase.kind === 'failed'
        ? 'Try Again'
        : playing
          ? isVoice
            ? 'Pause voice memo'
            : `Pause ${name}`
          : isVoice
            ? 'Play voice memo'
            : `Play ${name}`
  return (
    <div role="group" aria-label={isVoice ? 'Voice memo' : `Audio ${name}`} className="flex w-full max-w-[420px] flex-col gap-1.5 rounded-[14px] bg-selection px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <button type="button" aria-label={label} title={phase.kind === 'failed' ? phase.message : label} onClick={toggle} className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {phase.kind === 'loading' ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : phase.kind === 'failed' ? <RotateCw className="size-4" aria-hidden="true" /> : playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4 translate-x-px" aria-hidden="true" />}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={time}
          disabled={phase.kind !== 'ready'}
          aria-label={isVoice ? 'Voice memo position' : `Position in ${name}`}
          aria-valuetext={`${spokenPlayTime(time)} of ${spokenPlayTime(duration)}`}
          onChange={(event) => {
            if (audio.current) audio.current.currentTime = Number(event.target.value)
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-(--ink)"
        />
        <span className="shrink-0 text-[12px] text-secondary-ink tabular-nums">{playTime(playing || time > 0 ? time : duration)}</span>
        <button
          type="button"
          aria-label={`Playback speed ${speed}×`}
          title="Playback speed"
          onClick={() => {
            const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
            setSpeed(next)
            if (audio.current) audio.current.playbackRate = next
          }}
          className="shrink-0 cursor-pointer rounded-md px-1 text-[12px] font-semibold text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {speed}×
        </button>
      </div>
      {!isVoice && <span className="truncate text-[12px] text-secondary-ink">{name}</span>}
      {transcript && (
        <div className="flex flex-col gap-1">
          <button type="button" aria-expanded={showsTranscript} onClick={() => setShowsTranscript(!showsTranscript)} className="w-fit cursor-pointer text-[12.5px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {showsTranscript ? 'Hide Transcript' : 'Show Transcript'}
          </button>
          {showsTranscript && <p className="text-[13px] text-ink select-text">{transcript}</p>}
        </div>
      )}
      {phase.kind === 'ready' && (
        <audio
          ref={audio}
          src={phase.url}
          preload="metadata"
          onPlay={(event) => {
            startedPlaying(event.currentTarget)
            event.currentTarget.playbackRate = speed
            setPlaying(true)
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false)
            setTime(0)
          }}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        />
      )}
    </div>
  )
}

/** A video behind a play button: it's fetched when you ask for it, then plays in the message. */
function VideoMessage({ path }: { path: string }) {
  const name = fileName(path)
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useGatewayFile(path, wanted)
  if (phase.kind === 'failed') return <MediaProblem name={name} message={phase.message} retry={retry} />
  if (phase.kind === 'ready')
    return (
      <video src={phase.url} controls autoPlay aria-label={`Video ${name}`} onPlay={(event) => startedPlaying(event.currentTarget)} className="block max-h-[360px] w-full max-w-[420px] rounded-[14px] bg-code-fill" />
    )
  return (
    <button type="button" aria-label="Play video" aria-description={name} title={`Play ${name}`} onClick={() => setWanted(true)} className="flex h-[200px] w-full max-w-[360px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] bg-code-fill text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {phase.kind === 'loading' ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Play className="size-8" aria-hidden="true" />}
      <span className="max-w-[90%] truncate text-[12.5px]">{name}</span>
    </button>
  )
}

/** Any other file: its name, and the viewer on a click, which shows it or offers it to save. */
function MediaFile({ path }: { path: string }) {
  const source = useMediaSource()
  const name = fileName(path)
  const kind = fileKind(path)
  const viewable = kind !== 'other'
  return (
    <button
      type="button"
      onClick={() => source?.openFile({ name, path })}
      title={viewable ? `Open ${name}` : `Get ${name} from the gateway`}
      className={cn('flex w-full max-w-[360px] cursor-pointer items-center gap-2.5 rounded-[12px] border border-border bg-pane px-3 py-2.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50')}
    >
      {viewable ? <FileText className="size-5 shrink-0 text-secondary-ink" aria-hidden="true" /> : <Download className="size-5 shrink-0 text-secondary-ink" aria-hidden="true" />}
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13.5px] font-medium text-ink">{name}</span>
        <span className="text-[12px] text-secondary-ink">{viewable ? 'Open' : 'Get File'}</span>
      </span>
    </button>
  )
}
