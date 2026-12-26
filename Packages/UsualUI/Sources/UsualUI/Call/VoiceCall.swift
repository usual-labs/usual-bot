import AVFoundation
import HermesKit
import Observation
import Speech
import os

/// A spoken conversation with one agent, over its ordinary chat: what you say is sent as a
/// message when you pause, and the reply is read aloud as it streams. Speak while it talks to
/// cut it off. The turns stay in the chat.
@MainActor
@Observable
final class VoiceCall: CallHearing {
    enum Phase: Equatable {
        case starting
        case listening
        /// Your words are sent; the reply hasn't started.
        case thinking
        case speaking
        case ended
        case failed(String)
    }

    /// One side's words in the call's transcript.
    struct Line: Identifiable, Equatable {
        let id = UUID()
        let fromYou: Bool
        var text: String
    }

    private(set) var phase = Phase.starting
    /// What was said in this call, oldest first.
    private(set) var transcript: [Line] = []
    /// The last couple of seconds of loudness, for the bar's dots.
    private(set) var levels = [Double](repeating: 0, count: 14)
    /// Without echo cancellation the call takes turns: it doesn't listen while the agent speaks.
    private(set) var cancelsEcho = true
    /// What you're saying, as it's recognised.
    private(set) var heard = ""
    /// The sentence the agent is saying.
    private(set) var saying = ""
    /// How loud you are, 0…1.
    private(set) var level = 0.0
    var muted = false {
        // The audio reads the same switch, from before it's up (`CallMicrophone`).
        didSet { microphone.muted = muted }
    }
    private(set) var notice: CallWatch.Notice?
    /// On-device, a turn is the recognizer's words: there are none until it hears some.
    var ear: CallEar { heard.isEmpty ? .waiting : .hearing }

    let thread: ChatThread
    @ObservationIgnored private let microphone = CallMicrophone<CallAudio>(
        make: { try CallAudio.start(mute: $0) }, shut: { $0.shutdown() })
    private var audio: CallAudio? { microphone.audio }
    // Made when the call starts, not with it: `CallTray` makes a call each time its chat's view
    // updates and keeps only the first, and these two cost the main thread at every one.
    @ObservationIgnored private lazy var recognizer = SFSpeechRecognizer(locale: CallSettings.language)
    private var recognition: SFSpeechRecognitionTask?
    /// Which recognition is current; callbacks from earlier ones are ignored.
    private var listenToken = 0
    /// Recognition stays on the device until it fails to start there, as dictation's does.
    private var onDevice = true
    private var pause: Task<Void, Never>?
    private var loop: Task<Void, Never>?
    @ObservationIgnored private lazy var synthesizer = AVSpeechSynthesizer()
    private var reply = SpokenReply()
    /// Sentences waiting to be spoken.
    private var queue: [String] = []
    private var synthesizing = false
    /// Bumps when the agent is cut off, so its leftover audio is dropped.
    private var speechToken = 0
    /// Where the reply to your last words starts in the transcript.
    private var replyStart: Int?
    /// The room's quiet, to tell sound with no words from no sound at all.
    @ObservationIgnored private var floor = NoiseFloor()
    @ObservationIgnored private var watch = CallWatch()
    @ObservationIgnored private let started = Date()
    @ObservationIgnored private var sentAt: Date?
    @ObservationIgnored private var turns = 0
    /// The loudest sound since you were last heard, for the trace.
    @ObservationIgnored private var loudest = NoiseFloor.silence
    /// Recognition failures while the phone is locked or the app is away. A few in a row end the call.
    @ObservationIgnored private var awayRecognitionFails = 0

    /// How long a pause ends what you're saying.
    private static let pauseLength: Duration = .milliseconds(1100)

    init(thread: ChatThread) {
        self.thread = thread
    }

    func start() async {
        guard phase == .starting else { return }
        RealHardware.reach("speech recogniser and microphone (VoiceCall.start)")
        Trace.event(
            "call.start",
            "engine=on-device language=\(CallSettings.language.identifier(.bcp47)) local=\(recognizer?.supportsOnDeviceRecognition == true ? "yes" : "no")"
        )
        if let problem = await CallFeed.permissionProblem(speech: true) {
            fail(problem, reason: "permission")
            return
        }
        guard phase == .starting else { return }
        guard recognizer?.isAvailable == true else {
            fail(
                String(localized: "Speech recognition isn't available on this device right now."),
                reason: "recognizer-unavailable")
            return
        }
        do {
            // `nil`: the call ended while the microphone started, and it's stopped again.
            guard let audio = try await microphone.start() else { return }
            cancelsEcho = audio.cancelsEcho
            Self.log.notice(
                "Call audio started, echo cancellation \(audio.cancelsEcho ? "on" : "off", privacy: .public)")
        } catch let error as CallAudio.Problem {
            fail(error.message, reason: "no-microphone")
            return
        } catch {
            Self.log.error("Call audio failed: \(error.localizedDescription, privacy: .public)")
            fail(
                String(localized: "The microphone couldn't start: \(error.localizedDescription)"),
                reason: Trace.reason(error))
            return
        }
        phase = .listening
        listen()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                self?.tick()
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
    }

    func end() {
        guard phase != .ended else { return }
        if case .failed = phase {} else { Trace.event("call.end", "s=\(seconds) turns=\(turns)") }
        phase = .ended
        stop()
    }

    /// Ends the call with `message` in the bar; `reason` is for the trace, never words.
    private func fail(_ message: String, reason: String) {
        Trace.event("call.fail", "engine=on-device reason=\(reason) s=\(seconds)")
        phase = .failed(message)
        stop()
    }

    private var seconds: Int { Int(Date().timeIntervalSince(started)) }

    private func stop() {
        loop?.cancel()
        pause?.cancel()
        recognition?.cancel()
        synthesizer.stopSpeaking(at: .immediate)
        microphone.end()
    }

    /// The language changed in the settings: listen in the new one.
    func languageChanged() {
        recognizer = SFSpeechRecognizer(locale: CallSettings.language)
        onDevice = true
        if phase == .listening { listen() }
    }

    // MARK: Listening

    private func listen() {
        guard let recognizer, let audio else { return }
        recognition?.cancel()
        listenToken += 1
        let token = listenToken
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.requiresOnDeviceRecognition = onDevice && recognizer.supportsOnDeviceRecognition
        audio.listen(into: request)
        // `@Sendable`: the recognizer calls back on its own queue.
        recognition = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
            let words = result?.bestTranscription.formattedString
            let ended = error != nil || result?.isFinal == true
            let error = error as NSError?
            Task { @MainActor in self?.recognized(words, ended: ended, error: error, token: token) }
        }
    }

    /// What follows a recognition that ended: listen again, move off the device, or give up.
    enum AfterRecognition: Equatable {
        case listenAgain
        case useServer
        case fail(String)
    }

    /// Silence and cancelling end a recognition quietly, and so does any error once words came.
    /// Anything else is a recognizer that can't run (on a device without the language's speech
    /// model, `kLSRErrorDomain` 300): listening again would only fail again, at once.
    nonisolated static func afterRecognition(error: NSError?, heardWords: Bool, onDevice: Bool) -> AfterRecognition {
        guard let error, !heardWords else { return .listenAgain }
        // 216: cancelled; 1110: no speech heard; 301: request ended.
        if error.domain == "kAFAssistantErrorDomain", [216, 301, 1110].contains(error.code) { return .listenAgain }
        if onDevice { return .useServer }
        #if os(macOS)
            let settings = String(localized: "System Settings › Keyboard")
        #else
            let settings = String(localized: "Settings › General › Keyboard")
        #endif
        return .fail(
            String(
                localized:
                    "Speech recognition couldn't start (\(error.localizedDescription)). Turn on Dictation in \(settings), or pick another language."
            ))
    }

    private func recognized(_ words: String?, ended: Bool, error: NSError?, token: Int) {
        guard token == listenToken, phase != .ended else { return }
        if case .failed = phase { return }
        if ended, let error {
            Self.log.notice(
                "Recognition ended: \(error.domain, privacy: .public) \(error.code) \(error.localizedDescription, privacy: .public)"
            )
            Trace.event(
                "call.recognition.end", "domain=\(error.domain) code=\(error.code) local=\(onDevice ? "yes" : "no")")
            let heardWords = !(words ?? "").isEmpty || !heard.isEmpty
            switch Self.afterRecognition(error: error, heardWords: heardWords, onDevice: onDevice) {
            case .listenAgain: break
            case .useServer:
                Self.log.notice("On-device recognition can't start; using Apple's servers")
                onDevice = false
            case .fail(let message):
                fail(message, reason: "recognizer-\(error.code)")
                return
            }
            // Locked, recognition is reported both working and failing (`kAFAssistantErrorDomain`
            // 1700). A few failures in a row while away end the call with a sentence, rather than
            // looping silently.
            if CallAway.isAway, !heardWords {
                awayRecognitionFails += 1
                if awayRecognitionFails >= 3 {
                    fail(CallAway.endedWhileLocked, reason: "recognizer-away")
                    return
                }
            } else if heardWords {
                awayRecognitionFails = 0
            }
        } else if ended {
            awayRecognitionFails = 0
        }
        if let words, !words.isEmpty, words != heard {
            // A couple of words while the agent talks is you cutting in, not its own echo.
            // Not while your last words wait to be sent: there's nothing to cut off yet.
            if cancelsEcho, replyStart != nil, phase == .speaking || phase == .thinking,
                words.split(separator: " ").count >= 2
            {
                interrupt()
            }
            if heard.isEmpty, phase == .listening {
                turns += 1
                watch.turnStarted()
                if notice == .notHeard { notice = nil }
                Trace.event("call.turn.start", "engine=on-device floor=\(CallTrace.dB(floor.decibels))")
            }
            heard = words
            pause?.cancel()
            pause = Task { [weak self] in
                try? await Task.sleep(for: Self.pauseLength)
                guard !Task.isCancelled else { return }
                self?.finishSaying()
            }
        }
        // The recognizer stops after silence or about a minute: listen again.
        if ended, pause == nil || heard.isEmpty { listen() }
    }

    /// You paused: send what you said and listen for the next thing.
    private func finishSaying() {
        pause = nil
        let words = heard.trimmingCharacters(in: .whitespacesAndNewlines)
        heard = ""
        listen()
        guard !words.isEmpty, thread.canSend else { return }
        Trace.event("call.words", "engine=on-device count=\(CallTrace.words(in: words))")
        _ = watch.turnEnded(words: CallTrace.words(in: words))
        notice = nil
        transcript.append(Line(fromYou: true, text: words))
        phase = .thinking
        Task {
            // A reply you cut off is still stopping; sending now would steer it instead.
            for _ in 0..<30 where thread.state.isRunning {
                try? await Task.sleep(for: .milliseconds(100))
            }
            guard phase == .thinking, replyStart == nil else { return }
            thread.send(words, spoken: true)
            sentAt = .now
            replyStart = thread.state.items.count
            reply = SpokenReply()
        }
    }

    // MARK: Speaking

    /// Ten times a second: picks up new sentences of the reply and notices when it's done.
    private func tick() {
        if let audio, !audio.keepListening() {
            fail(CallAway.microphoneStopped(), reason: "microphone-stopped")
            return
        }
        level = audio?.level ?? 0
        watchSilence(audio?.decibels ?? NoiseFloor.silence)
        levels = Array(levels.dropFirst()) + [phase == .listening && !muted ? level : 0]
        guard let replyStart, phase == .thinking || phase == .speaking else { return }
        let done = !thread.state.isRunning
        queue += reply.sentences(in: replyText(from: replyStart), final: done)
        speakNext()
        if done, queue.isEmpty, !synthesizing, audio?.isSpeaking != true {
            self.replyStart = nil
            saying = ""
            phase = .listening
            // Taking turns: the agent is done, so listen again from a clean start.
            if !cancelsEcho { listen() }
        }
    }

    /// Sound and no words for a while says so on the bar: the recognizer may not know the
    /// language you speak, or not hear you well enough.
    private func watchSilence(_ decibels: Double) {
        guard phase == .listening, !muted else { return watch.pause() }
        let now = Date().timeIntervalSince(started)
        let isSound = floor.isSound(decibels)
        floor.add(decibels, at: now)
        guard heard.isEmpty, pause == nil else {
            loudest = NoiseFloor.silence
            return watch.pause()
        }
        loudest = max(loudest, decibels)
        if let raised = watch.waiting(isSound: isSound, at: now) {
            notice = raised
            Trace.event(
                "call.notice",
                "engine=on-device kind=\(CallWatch.name(raised)) floor=\(CallTrace.dB(floor.decibels)) loudest=\(CallTrace.dB(loudest)) local=\(onDevice ? "yes" : "no")"
            )
        }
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

    private func speakNext() {
        guard !synthesizing, !queue.isEmpty, let audio else { return }
        let sentence = queue.removeFirst()
        if phase != .speaking, !cancelsEcho {
            // Taking turns: stop listening so the agent's voice isn't heard as yours.
            listenToken += 1
            recognition?.cancel()
            audio.listen(into: nil)
            heard = ""
        }
        synthesizing = true
        saying = sentence
        if let sentAt {
            Trace.event("call.reply.first", "engine=on-device ms=\(Int(Date().timeIntervalSince(sentAt) * 1000))")
            self.sentAt = nil
        }
        if phase == .speaking, let last = transcript.last, !last.fromYou {
            transcript[transcript.count - 1].text += " " + sentence
        } else {
            transcript.append(Line(fromYou: false, text: sentence))
        }
        phase = .speaking
        let utterance = CallSettings.utterance(sentence)
        let token = speechToken
        // `@Sendable`: the synthesizer hands buffers over on its own queue. An empty buffer
        // means the sentence is done.
        synthesizer.write(utterance) { @Sendable [weak self] buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else {
                Task { @MainActor in self?.sentenceWritten(token) }
                return
            }
            audio.play(pcm)
        }
    }

    private func sentenceWritten(_ token: Int) {
        guard token == speechToken else { return }
        synthesizing = false
        speakNext()
    }

    /// You spoke over the agent: stop its voice and its turn, and listen.
    private func interrupt() {
        speechToken += 1
        synthesizer.stopSpeaking(at: .immediate)
        audio?.stopSpeaking()
        queue = []
        synthesizing = false
        saying = ""
        replyStart = nil
        if thread.state.isRunning { thread.stop() }
        phase = .listening
    }

    private static let log = Logger(subsystem: "UsualBot", category: "call")
}
