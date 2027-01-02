/**
 * Records a voice note for the message box, separate from dictation: the recording itself goes to
 * the Bot, as a file, and the Bot's own speech-to-text writes down what it says (`voiceNote.ts`).
 * Recorded with gateway dictation's microphone (`microphone.ts`), in MP4 where the browser can.
 * The iPhone stops a note for a call or when the app leaves the screen; a browser keeps the
 * microphone then, so nothing here watches for it.
 */
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'
import { isVoiceNote, voiceNoteFileName, voiceNoteMessage } from '@/model/chat/voiceNote'
import { Observable } from '@/model/observable'
import type { OpenMicrophone } from '@/model/voice/dictationGateway'
import { Microphone, microphoneProblem } from '@/model/voice/microphone'
import { type GatewayTranscriber, transcriptionProblem } from '@/model/voice/transcription'

/** What the Bot's speech-to-text made of a note waiting in the box. */
export type VoiceNoteTranscript =
  | { kind: 'pending' }
  | { kind: 'heard'; words: string }
  /** Nothing was said in it: it goes as audio alone. */
  | { kind: 'silent' }
  /** The gateway couldn't transcribe it, and why. Sending tries once more, as the reason may be gone by then (a note recorded offline). */
  | { kind: 'failed'; why: string }

/** MP4 first, then Opus in Ogg or WebM. */
const noteTypes = ['audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm']

type Recording = Awaited<ReturnType<OpenMicrophone>>

export class VoiceNoteRecorder extends Observable {
  /** A short note: five minutes, then it stops by itself and goes in the box. */
  static limitSeconds = 300
  /** One waveform bar per this long, as dictation's. */
  static readonly barIntervalMs = 70

  phase: 'idle' | 'starting' | 'recording' | 'paused' = 'idle'
  /** Microphone levels, newest last, for the bars. */
  levels: number[] = []
  seconds = 0
  /** Why the last note didn't start or wasn't kept, in words. */
  problem: string | null = null
  transcripts = new Map<string, VoiceNoteTranscript>()
  durations = new Map<string, number>()
  /** A message is waiting for its note's transcript before it goes. */
  isSending = false
  /** Words for screen readers. */
  announcement = ''

  private recording: Recording | null = null
  /** Counts notes started, so one stopped while the browser asked doesn't start after all. */
  private started = 0
  private ticker: ReturnType<typeof setInterval> | null = null
  private jobs = new Map<string, Promise<string | null>>()
  private add: ((files: Attachment[]) => void) | null = null
  private transcriber: GatewayTranscriber | null = null
  private profile: string | null = null
  private loudest = 0
  private lastBar = 0

  constructor(private readonly openMicrophone: OpenMicrophone = (options) => Microphone.open(options)) {
    super()
  }

  get isRecording(): boolean {
    return this.phase !== 'idle'
  }

  /** Asks for the microphone the first time, then records. `add` takes the note when it stops. */
  start(transcriber: GatewayTranscriber | null, profile: string | null, add: (files: Attachment[]) => void) {
    if (this.phase !== 'idle') return
    const started = ++this.started
    this.problem = null
    this.phase = 'starting'
    this.add = add
    this.transcriber = transcriber
    this.profile = profile
    this.changed()
    this.openMicrophone({ echoCancellation: true, record: true, recordingTypes: noteTypes }).then(
      (recording) => {
        if (this.started !== started || this.phase !== 'starting') {
          recording.close() // Cancelled while the browser asked.
          return
        }
        this.begin(recording)
      },
      (error: unknown) => {
        if (this.started !== started) return
        this.phase = 'idle'
        this.problem = microphoneProblem(error)
        this.changed()
      }
    )
  }

  private begin(recording: Recording) {
    this.recording = recording
    this.levels = []
    this.seconds = 0
    this.loudest = 0
    this.lastBar = 0
    this.phase = 'recording'
    this.announcement = 'Recording a voice note'
    recording.onLevel = (level) => this.heard(level)
    this.tick(recording)
    this.changed()
  }

  private tick(recording: Recording) {
    this.ticker = setInterval(() => {
      if (this.recording !== recording) return
      this.seconds = recording.seconds
      this.changed()
      if (this.seconds >= VoiceNoteRecorder.limitSeconds) void this.finish()
    }, 250)
  }

  /** Waits, keeping what's recorded: to listen to it, go on, send it or throw it away. */
  pause() {
    const recording = this.recording
    if (this.phase !== 'recording' || !recording?.pause) return
    recording.pause()
    this.stopTicking()
    this.seconds = recording.seconds
    this.phase = 'paused'
    this.announcement = 'Paused'
    this.changed()
  }

  resume() {
    const recording = this.recording
    if (this.phase !== 'paused' || !recording?.resume) return
    recording.resume()
    this.phase = 'recording'
    this.announcement = 'Recording'
    this.tick(recording)
    this.changed()
  }

  /** What's recorded so far, while it's paused. */
  async soFar(): Promise<Blob | null> {
    return this.phase === 'paused' ? ((await this.recording?.soFar?.()) ?? null) : null
  }

  private heard(level: number, now = performance.now()) {
    if (this.phase !== 'recording') return
    this.loudest = Math.max(this.loudest, level)
    if (now - this.lastBar < VoiceNoteRecorder.barIntervalMs) return
    this.levels = [...this.levels, this.loudest].slice(-240)
    this.loudest = 0
    this.lastBar = now
    this.changed()
  }

  private stopTicking() {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  /** Stops and puts the note in the box, where it waits for Send; `to` takes it instead. */
  async finish(to?: (files: Attachment[]) => void) {
    const recording = this.recording
    if ((this.phase !== 'recording' && this.phase !== 'paused') || !recording) return this.cancel()
    this.stopTicking()
    this.recording = null
    this.phase = 'idle'
    const add = to ?? this.add
    this.add = null
    const length = recording.seconds
    this.changed()
    const audio = await recording.stop()
    if (length < 0.5 || !audio || audio.size === 0) {
      this.problem = 'Too short to keep. Record a little more.'
      this.changed()
      return
    }
    const note: Attachment = { id: uuid(), name: voiceNoteFileName(audio.type), data: audio }
    this.durations.set(note.id, length)
    this.transcribe(note)
    add?.([note])
    this.announcement = to ? 'Voice note sent' : 'Voice note added'
    this.changed()
  }

  /** Stops and throws the recording away. */
  cancel() {
    this.started++
    this.stopTicking()
    this.recording?.close()
    this.recording = null
    this.phase = 'idle'
    this.add = null
    this.changed()
  }

  dismissProblem() {
    if (this.problem === null) return
    this.problem = null
    this.changed()
  }

  /** Starts on the Bot's speech-to-text as soon as the note is made, so it's usually back by Send. */
  private transcribe(note: Attachment) {
    const transcriber = this.transcriber
    if (!transcriber) {
      this.transcripts.set(note.id, { kind: 'failed', why: 'No gateway to transcribe it.' })
      return
    }
    this.transcripts.set(note.id, { kind: 'pending' })
    const job = note.data
      .arrayBuffer()
      .then((bytes) => transcriber.transcribe(new Uint8Array(bytes), note.data.type || 'audio/webm', this.profile))
      .then(
        (words) => {
          this.transcripts.set(note.id, words === '' ? { kind: 'silent' } : { kind: 'heard', words })
          this.changed()
          return words === '' ? null : words
        },
        (error: unknown) => {
          this.transcripts.set(note.id, { kind: 'failed', why: transcriptionProblem(error) })
          this.changed()
          return null
        }
      )
    this.jobs.set(note.id, job)
    this.changed()
  }

  /** The message to send with `files`: with its voice note's transcript, once that's back. */
  async message(text: string, files: readonly Attachment[]): Promise<string> {
    const note = files.find((file) => isVoiceNote(file.name))
    if (!note || !this.jobs.has(note.id)) return text
    this.isSending = true
    this.changed()
    try {
      if (this.transcripts.get(note.id)?.kind === 'failed') this.transcribe(note)
      const job = this.jobs.get(note.id)
      return job ? voiceNoteMessage(text, await job) : text
    } finally {
      this.isSending = false
      this.changed()
    }
  }

  /** Whether `files` already hold a note: a message takes one. */
  static hasNote(files: readonly Attachment[]): boolean {
    return files.some((file) => isVoiceNote(file.name))
  }
}

/** "1:05": minutes and seconds. */
export function noteClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** What the box's chip says about a note's transcript. */
export function transcriptLine(transcript: VoiceNoteTranscript | undefined): string | null {
  switch (transcript?.kind) {
    case 'pending':
      return 'Transcribing…'
    case 'heard':
      return `“${transcript.words}”`
    case 'silent':
      return 'No words heard. It goes as audio only.'
    case 'failed':
      return `Not transcribed: ${transcript.why} Send tries again.`
    default:
      return null
  }
}
