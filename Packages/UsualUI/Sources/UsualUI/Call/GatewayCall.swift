import AVFoundation
import HermesKit
import Observation
import os

/// A call through the Bot's own speech providers on Hermes (its `stt` and `tts` settings, the
/// `chained` voice mode): the device hears when you start and stop talking, the gateway turns
/// what you said into words, the words go to the chat as a message, and the reply comes back in
/// the gateway's voice, sentence by sentence as it's written. Speak over it to cut it off. Your
/// voice leaves the device, and the providers may bill the gateway's owner.
@MainActor
@Observable
final class GatewayCall: CallEngine, CallHearing {
    private(set) var phase = VoiceCall.Phase.starting
    private(set) var ear = CallEar.waiting
    private(set) var notice: CallWatch.Notice?
    private(set) var transcript: [VoiceCall.Line] = []
    /// What the gateway has heard of your turn so far, when it can stream words.
    private(set) var heard = ""
    private(set) var levels = [Double](repeating: 0, count: 14)
    var muted = false {
        // The audio reads the same switch, from before it's up (`CallMicrophone`).
        didSet { microphone.muted = muted }
    }

    let thread: ChatThread
    @ObservationIgnored private let profile: String
    @ObservationIgnored private let transcriber: GatewayTranscriber
    @ObservationIgnored private let speaker: GatewaySpeaker
    @ObservationIgnored private let microphone = CallMicrophone<CallAudio>(
        make: { try CallAudio.start(mute: $0) }, shut: { $0.shutdown() })
    private var audio: CallAudio? { microphone.audio }
    @ObservationIgnored private let tap = TurnTap()
    @ObservationIgnored private var detector = TurnDetector()
    @ObservationIgnored private var watch = CallWatch()
    /// When your turn started, ended, or came back with no words; and when your words were sent.
    @ObservationIgnored private var turnStarted: TimeInterval = 0
    @ObservationIgnored private var missedAt: TimeInterval = 0
    @ObservationIgnored private var sentAt: TimeInterval?
    @ObservationIgnored private var turns = 0
    /// The loudest sound since your last turn started, for the trace.
    @ObservationIgnored private var loudest = NoiseFloor.silence
    @ObservationIgnored private var loop: Task<Void, Never>?
    /// The turn being transcribed, between the end of your words and the message.
    @ObservationIgnored private var hearing: Task<Void, Never>?
    @ObservationIgnored private var turn: TranscriptionStream?
    @ObservationIgnored private let lease = "usualbot:call:\(UUID().uuidString)"
    @ObservationIgnored private let started = Date()
    @ObservationIgnored private var leased = false

    // The reply being spoken.
    @ObservationIgnored private var replyStart: Int?
    @ObservationIgnored private var reply = SpokenReply()
    @ObservationIgnored private var speech: SpeechStream?
    @ObservationIgnored private var playing: Task<Void, Never>?
    /// The reply's sentences, kept for `/api/audio/speak` if the stream can't say them.
    @ObservationIgnored private var sentences: [String] = []
    @ObservationIgnored private var sentDone = false
    @ObservationIgnored private var speechOver = false

    init(thread: ChatThread, profile: String, transcriber: GatewayTranscriber, speaker: GatewaySpeaker) {
        self.thread = thread
        self.profile = profile
        self.transcriber = transcriber
        self.speaker = speaker
    }

    func start() async {
        guard phase == .starting else { return }
        Trace.event("call.start", "engine=gateway")
        if let problem = await CallFeed.permissionProblem(speech: false) {
            fail(problem, reason: "permission")
            return
        }
        guard phase == .starting else { return }
        do {
            // `nil`: the call ended while the microphone started, and it's stopped again.
            guard let audio = try await microphone.start() else { return }
            Self.speedGatewayVoice(audio)
            Self.log.notice(
                "Gateway call started, echo cancellation \(audio.cancelsEcho ? "on" : "off", privacy: .public)")
        } catch let error as CallAudio.Problem {
            fail(error.message, reason: "no-microphone")
            return
        } catch {
            fail(
                String(localized: "The microphone couldn't start: \(error.localizedDescription)"),
                reason: Trace.reason(error))
            return
        }
        let tap = tap
        audio?.listen(pcm: { tap.add($0) })
        transcriber.warmUp(lease, active: true, profile: profile)
        speaker.warmUp(lease, active: true, profile: profile)
        leased = true
        phase = .listening
        loop = Task { [weak self] in
            while !Task.isCancelled {
                self?.tick()
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }

    func end() {
        guard phase != .ended else { return }
        if case .failed = phase {} else { Trace.event("call.end", "s=\(Int(now)) turns=\(turns)") }
        phase = .ended
        stop()
    }

    /// Ends the call with `message` on the bar; `reason` is for the trace, never words.
    private func fail(_ message: String, reason: String) {
        Self.log.error("Gateway call failed: \(message, privacy: .public)")
        Trace.event("call.fail", "engine=gateway reason=\(reason) s=\(Int(now))")
        phase = .failed(message)
        stop()
    }

    private var now: TimeInterval { Date().timeIntervalSince(started) }

    private func stop() {
        loop?.cancel()
        hearing?.cancel()
        turn?.cancel()
        stopSpeech()
        microphone.end()
        tap.end()
        guard leased else { return }
        leased = false
        transcriber.warmUp(lease, active: false, profile: profile)
        speaker.warmUp(lease, active: false, profile: profile)
    }

    // MARK: The loop

    /// Twenty times a second: your loudness for turns, and the reply's new sentences.
    private func tick() {
        if let audio, !audio.keepListening() {
            fail(CallAway.microphoneStopped(), reason: "microphone-stopped")
            return
        }
        let decibels = audio?.decibels ?? NoiseFloor.silence
        levels = Array(levels.dropFirst()) + [phase == .listening && !muted ? CallAudio.level(decibels: decibels) : 0]
        listen(decibels)
        feedReply()
    }

    private func listen(_ decibels: Double) {
        guard let audio else { return }
        let now = now
        switch phase {
        case .listening where hearing == nil:
            // Muted, nothing is heard and nothing is learnt about the room; a turn under way ends.
            let event = muted ? detector.muted(at: now) : detector.heard(decibels, at: now)
            switch event {
            case .started: beginTurn()
            case .ended:
                endTurn()
                if detector.waitsForQuiet { raise(.tooNoisy) }
            case nil:
                // Waiting out a loud room says so already (`tooNoisy`).
                if muted || detector.speaking || detector.waitsForQuiet {
                    watch.pause()
                } else {
                    loudest = max(loudest, decibels)
                    if let raised = watch.waiting(isSound: detector.floor.isSound(decibels), at: now) { raise(raised) }
                }
            }
            if ear == .missed, now - missedAt >= 3 { ear = .waiting }
        case .thinking, .speaking:
            watch.pause()
            // Without echo cancellation the microphone hears the Bot: take turns instead.
            guard audio.cancelsEcho, hearing == nil, !muted else { return }
            if detector.heard(decibels, at: now, overBot: true) == .started { interrupt() }
        default: break
        }
        if notice == .tooNoisy, !detector.waitsForQuiet { notice = nil }
    }

    private func raise(_ notice: CallWatch.Notice) {
        self.notice = notice
        Trace.event(
            "call.notice",
            Trace.fields(
                "engine=gateway", "kind=\(CallWatch.name(notice))", "floor=\(CallTrace.dB(detector.floor.decibels))",
                "threshold=\(CallTrace.dB(detector.threshold))", "loudest=\(CallTrace.dB(loudest))",
                "peak=\(CallTrace.dB(detector.peak))"))
    }

    // MARK: Your turn

    private func beginTurn() {
        turnStarted = now
        turns += 1
        loudest = NoiseFloor.silence
        watch.turnStarted()
        if notice == .notHeard { notice = nil }
        ear = .hearing
        Trace.event(
            "call.turn.start",
            "engine=gateway floor=\(CallTrace.dB(detector.floor.decibels)) threshold=\(CallTrace.dB(detector.threshold))"
        )
        let turn = transcriber.stream(profile: profile) { [weak self] words in
            guard let self, phase == .listening else { return }
            heard = words
            detector.heardWords(at: Date().timeIntervalSince(started))
        }
        self.turn = turn
        tap.begin(turn)
    }

    /// You stopped talking: the gateway's words for it become the next message.
    private func endTurn() {
        let audio = tap.end()
        guard let turn else { return }
        self.turn = nil
        phase = .thinking
        Trace.event(
            "call.turn.end",
            Trace.fields(
                "engine=gateway", "ms=\(Int((now - turnStarted) * 1000))",
                "floor=\(CallTrace.dB(detector.floor.decibels))", "peak=\(CallTrace.dB(detector.peak))",
                "bytes=\(audio.count)"))
        let waited = ContinuousClock.now
        hearing = Task { [weak self] in
            let words: String
            do {
                words = try await Self.words(turn, audio: audio, transcriber: self?.transcriber, profile: self?.profile)
            } catch {
                self?.hearing = nil
                guard !Task.isCancelled else { return }
                self?.fail(GatewayTranscriber.problem(for: error, use: .call), reason: Trace.reason(error))
                return
            }
            guard let self, !Task.isCancelled else { return }
            let count = CallTrace.words(in: words)
            Trace.event(
                "call.words",
                "engine=gateway count=\(count) ms=\(Trace.milliseconds(since: waited))\(Self.isShort(audio) ? " short=yes" : "")"
            )
            if let raised = watch.turnEnded(words: count) {
                raise(raised)
            } else if count > 0, notice != .tooNoisy {
                notice = nil
            }
            await send(words)
            // Until it's sent, nothing you say cuts in: there's no reply to cut off yet.
            hearing = nil
        }
    }

    /// The stream's final words, or else the turn uploaded.
    private static func words(
        _ turn: TranscriptionStream, audio: Data, transcriber: GatewayTranscriber?, profile: String?
    ) async throws -> String {
        if let words = await turn.finish() { return words }
        guard !isShort(audio), let transcriber else { return "" }
        return try await transcriber.transcribe(TurnTap.wav(audio), mimeType: "audio/wav", profile: profile)
    }

    /// Under 0.3 s is a noise, not words.
    private static func isShort(_ audio: Data) -> Bool {
        audio.count < 16_000 * 2 * 3 / 10
    }

    private func send(_ words: String) async {
        heard = ""
        detector.reset()
        guard !words.isEmpty else {
            // Never a silent return to listening: the bar says it didn't catch that.
            ear = .missed
            missedAt = now
            phase = .listening
            return
        }
        ear = .waiting
        // A reply you cut off is still stopping; sending now would steer it instead.
        for _ in 0..<30 where thread.state.isRunning {
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard phase == .thinking else { return }
        guard thread.canSend else {
            fail(String(localized: "The chat disconnected. Call again when it's back."), reason: "chat-disconnected")
            return
        }
        transcript.append(VoiceCall.Line(fromYou: true, text: words))
        thread.send(words, spoken: true)
        sentAt = now
        replyStart = thread.state.items.count
        detector.startAfter = TurnDetector.bargeInAfter
        reply = SpokenReply()
        sentences = []
        sentDone = false
        speechOver = false
    }

    // MARK: The reply

    private func feedReply() {
        guard let replyStart, phase == .thinking || phase == .speaking else { return }
        let done = !thread.state.isRunning
        let new = reply.sentences(in: replyText(from: replyStart), final: done)
        if !new.isEmpty {
            if sentences.isEmpty, let sentAt {
                Trace.event("call.reply.text", "engine=gateway ms=\(Int((now - sentAt) * 1000))")
            }
            let speech = speech ?? openSpeech()
            for sentence in new {
                sentences.append(sentence)
                speech.say(sentence)
                // One line per reply: the first sentence starts it.
                if sentences.count > 1, let last = transcript.last, !last.fromYou {
                    transcript[transcript.count - 1].text += " " + sentence
                } else {
                    transcript.append(VoiceCall.Line(fromYou: false, text: sentence))
                }
            }
        }
        guard done else { return }
        if !sentDone {
            sentDone = true
            speech?.done()
            if speech == nil { speechOver = true }
        }
        if speechOver, audio?.isSpeaking != true { replyFinished() }
    }

    private func openSpeech() -> SpeechStream {
        let speech = speaker.stream(profile: profile)
        self.speech = speech
        playing = Task { [weak self] in
            var rate = 24_000.0
            // Until the reply is heard to be a voice, its audio waits here to be checked.
            var held = Data()
            var checked = false
            for await event in speech.events {
                guard let self, !Task.isCancelled else { return }
                switch event {
                case .start(let sampleRate):
                    rate = sampleRate
                    held = Data()
                    checked = false
                case .pcm(let pcm) where checked:
                    play(pcm, rate: rate)
                case .pcm(let pcm):
                    held += pcm
                    // A fifth of a second is enough to tell.
                    guard held.count >= Int(rate / 5) * 2 else { continue }
                    guard let voice = check(held) else { return }
                    play(held, rate: rate)
                    held = Data()
                    checked = voice
                case .end:
                    guard !held.isEmpty else { break }
                    guard check(held) != nil else { return }
                    play(held, rate: rate)
                    held = Data()
                case .fallback:
                    await speakClips()
                    return
                }
            }
            self?.speechOver = true
        }
        return speech
    }

    private func play(_ pcm: Data, rate: Double) {
        startSpeaking()
        audio?.play(pcm16: pcm, sampleRate: rate)
    }

    /// `true` if the audio is a voice, `false` if too quiet to tell, and `nil`, with the call
    /// stopped, if it's noise: garbled audio is never played loud into someone's ear.
    private func check(_ pcm: Data) -> Bool? {
        switch PCMCheck.judge(pcm16: pcm) {
        case .speech: return true
        case .quiet: return false
        case .noise:
            fail(
                String(
                    localized:
                        "The gateway's voice came back as noise. Try again, or use On-device."),
                reason: "voice-noise")
            return nil
        }
    }

    /// The stream couldn't speak: each sentence as a clip instead, waiting for the ones still
    /// being written.
    private func speakClips() async {
        var next = 0
        while !Task.isCancelled {
            if next < sentences.count {
                let sentence = sentences[next]
                next += 1
                do {
                    let clip = try await speaker.speak(sentence, profile: profile)
                    guard !Task.isCancelled else { return }
                    startSpeaking()
                    guard audio?.play(clip: clip.audio, fileExtension: clip.fileExtension) == true else {
                        fail(
                            String(localized: "The gateway's voice came in a format this device can't play."),
                            reason: "voice-format")
                        return
                    }
                } catch {
                    guard !Task.isCancelled else { return }
                    fail(GatewaySpeaker.problem(for: error), reason: Trace.reason(error))
                    return
                }
            } else if sentDone {
                speechOver = true
                return
            } else {
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
    }

    /// Speed on the gateway's voice, once audio is up. `start` calls this.
    nonisolated static func speedGatewayVoice(_ audio: CallAudio) {
        audio.followSavedSpeed()
    }

    /// The reply's voice is playing: how long it took from your words to it, once a reply.
    private func startSpeaking() {
        guard phase == .thinking else { return }
        phase = .speaking
        if let sentAt {
            Trace.event("call.reply.first", "engine=gateway ms=\(Int((now - sentAt) * 1000))")
            self.sentAt = nil
        }
    }

    private func replyFinished() {
        Trace.event(
            "call.reply.end", "engine=gateway sentences=\(sentences.count) spoke=\(sentAt == nil ? "yes" : "no")")
        sentAt = nil
        stopSpeech()
        replyStart = nil
        detector.reset()
        detector.startAfter = TurnDetector.listenAfter
        phase = .listening
    }

    private func stopSpeech() {
        playing?.cancel()
        playing = nil
        speech?.stop()
        speech = nil
        audio?.stopSpeaking()
    }

    /// You spoke over the Bot: stop its voice and its turn, and hear you out.
    private func interrupt() {
        stopSpeech()
        replyStart = nil
        if thread.state.isRunning { thread.stop() }
        detector.startAfter = TurnDetector.listenAfter
        phase = .listening
        // The detector already counts you as talking; what you said so far is in the pre-roll.
        beginTurn()
    }

    private func replyText(from start: Int) -> String {
        let items = thread.state.items
        var parts: [String] = []
        if start < items.count {
            for item in items[start...] {
                if case .assistant(let text) = item.content { parts.append(text) }
            }
        }
        if !thread.state.draft.isEmpty { parts.append(thread.state.draft) }
        return parts.joined(separator: "\n\n")
    }

    private static let log = Logger(subsystem: "UsualBot", category: "call")
}
