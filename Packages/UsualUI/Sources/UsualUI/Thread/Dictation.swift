import AVFoundation
import HermesKit
import Observation
import Speech
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// Speech to text for the message box. On-device, with Apple's recognizer (on the device when it
/// can be, so audio stays local and it works offline), words appear as you speak and stop when you
/// tap the button again, send, or the recognizer ends (about a minute). Through the gateway
/// (`DictationSettings`, `DictationGateway.swift`), the Bot's own speech-to-text hears you: live
/// words where the gateway streams them, otherwise all at once after you stop.
@MainActor
@Observable
final class Dictation {
    enum State: Equatable {
        case idle
        case starting
        case listening
        /// The recording is with the gateway, or with On-device after the gateway failed; or, after
        /// `stop(then:)`, On-device's recognizer is finishing its last words.
        case transcribing
        /// Microphone or speech recognition is off for the app; the message says where to turn it on.
        case denied(String)
        case failed(String)
    }

    // Set here and in DictationGateway.swift; views only read them. A take that ends does so in
    // `endMotion`, in one animation; Send's and ✕'s at once, as the screen holding while they
    // work broke the animation into steps.
    var state: State {
        get { phase }
        set {
            guard let endMotion, Self.isActive(phase), !Self.isActive(newValue) else {
                phase = newValue
                return
            }
            if sending != nil || endsAtOnce {
                withTransaction(\.disablesAnimations, true) { phase = newValue }
            } else {
                withAnimation(endMotion) { phase = newValue }
            }
        }
    }
    private var phase = State.idle {
        didSet {
            Self.running[ObjectIdentifier(self)] = isActive ? Running(dictation: self) : nil
            if phase == .listening, listenedSince == nil { listenedSince = now() }
            if phase != .listening, listenedSince != nil, listenedUntil == nil { listenedUntil = now() }
            // However a recording ends (its words, a failure, a refusal, the limit, Try Again),
            // what waits for its last words (`stop(then:)`) runs then: nothing stays held. So do
            // Stop's wait to type (`stopToEdit`) and its wait for the keys (`awaitsKeys`).
            if !isActive {
                editsWhenIn = false
                awaitsKeys = false
                settle()
            }
        }
    }
    /// The iPhone's: how a take's end animates (`state`). `nil` leaves it to the view.
    @ObservationIgnored var endMotion: Animation?
    /// ✕ is ending the take, at once: the box takes the words back with no animation.
    @ObservationIgnored private(set) var endsAtOnce = false
    /// Every dictation listening or transcribing now, so push-to-talk doesn't take the
    /// microphone from the message box's. Held weakly: a box that goes mid-dictation mustn't
    /// block push-to-talk for good.
    static var active: Set<ObjectIdentifier> {
        Set(running.filter { $0.value.dictation?.isActive == true }.keys)
    }
    private static var running: [ObjectIdentifier: Running] = [:]
    private struct Running {
        weak var dictation: Dictation?
    }
    /// The microphone's recent loudness, 0…1, oldest first: the loudest of each `barInterval`
    /// while listening, for the waveform. It stays as it was once you stop.
    private(set) var levels: [Double] = []
    /// The recording is going to the gateway: sending waits for its words.
    var throughGateway = false
    /// The gateway couldn't transcribe the recording, which is kept to try again (`transcribeAgain`).
    var keptRecording = false
    /// The kept recording may yet be transcribed by the gateway: a second try can work. Not when
    /// it's too long for the gateway or couldn't be read.
    var retriable = false
    /// Whether live words come: `nil` until known. On-device's always do; a gateway that can't
    /// stream says so before any (`GatewayEars.begin`), and its words come after Stop.
    var wordsLive: Bool?
    /// The words landed after Stop to edit (`stopToEdit`): the take keeps its look until the keys
    /// are up (`keysUp`), so the box changes once, with them. Any other end clears it.
    private(set) var awaitsKeys = false
    /// Stop was pressed to edit the words. Anything else that ends the take clears it.
    @ObservationIgnored private var editsWhenIn = false
    /// Seconds before gateway dictation stops by itself, in its last 15.
    var secondsLeft: Double?
    /// Send was pressed while dictating, or push-to-talk let go (`sendOnceHeard`): `true` to queue.
    private(set) var sending: Bool?
    /// When this take began listening, not starting, and when it stopped: the Mac's timer.
    private(set) var listenedSince: Date?
    private(set) var listenedUntil: Date?
    /// The time, for the timer; tests set it.
    @ObservationIgnored var now: () -> Date = { .now }

    /// Seconds listened by `date`, held once listening stopped; `nil` before it began.
    func listened(at date: Date) -> TimeInterval? {
        listenedSince.map { (listenedUntil ?? date).timeIntervalSince($0) }
    }

    @ObservationIgnored private var session: (any SpeechRecording)?
    /// Counts recordings. Only the latest may write to the box or end: a stopped recognizer still
    /// sends its final words, which landed after Send and put the message back.
    @ObservationIgnored private var recording = 0
    /// Reads the box, and writes to it through `start`'s `update`.
    @ObservationIgnored private var box: (current: @MainActor () -> String, update: @MainActor (String) -> Void)?
    /// The box's text as dictation last left it.
    @ObservationIgnored private var written = ""
    /// What the message box held when listening started; speech goes after it.
    @ObservationIgnored var prefix = ""
    /// Words arrived in this recording, so an error ends dictation rather than preventing it.
    @ObservationIgnored var heardWords = false
    /// The gateway recording in progress, and what it delivers to (`DictationGateway.swift`).
    @ObservationIgnored var gateway: GatewayJob?
    /// Asks for what On-device needs, then starts Apple's recognizer. Tests put fakes here.
    @ObservationIgnored var permission: @MainActor () async -> String? = { await Dictation.permissionProblem() }
    /// How long `stop(then:)` waits for On-device's final words; tests shorten it.
    @ObservationIgnored var settleWait = Dictation.settleLimit
    @ObservationIgnored var recognizer: @MainActor (SpeechCallbacks) throws -> any SpeechRecording = {
        try SpeechSession(callbacks: $0)
    }
    /// The loudest sound since the last bar, and when that bar was added.
    /// Push-to-talk: what runs once the last words are in, after `stop(then:)`.
    @ObservationIgnored private var settled: (@MainActor () -> Void)?
    @ObservationIgnored private var loudest = 0.0
    @ObservationIgnored private var lastBar = ContinuousClock.now
    /// iPhone: leaving the screen stops a take (`stopForLeaving`).
    @ObservationIgnored private var leaveObserver: NSObjectProtocol?

    /// One waveform bar per this long.
    static let barInterval: Duration = .milliseconds(70)
    /// More bars than the widest message box shows.
    static let barCount = 240

    init() {
        #if os(iOS)
            leaveObserver = NotificationCenter.default.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.stopForLeaving() }
            }
        #endif
    }

    isolated deinit {
        if let leaveObserver { NotificationCenter.default.removeObserver(leaveObserver) }
    }

    /// iPhone: the app left the screen. Stop listening and keep the words already in the box;
    /// gateway dictation transcribes what it recorded. Doing nothing would keep the microphone
    /// on once `audio` is a background mode.
    func stopForLeaving() {
        guard isListening else { return }
        stop()
    }

    var isListening: Bool { state == .listening || state == .starting }
    /// Listening or transcribing: the button belongs to dictation.
    var isActive: Bool { Self.isActive(state) }
    static func isActive(_ state: State) -> Bool {
        state == .listening || state == .starting || state == .transcribing
    }

    /// Starts listening. `update` gets the box's whole new text each time the words change, and
    /// `current` reads it. With `ears` the gateway hears you (`GatewayMicrophone`). On-device
    /// returns the task that starts the recognizer, for tests to wait on.
    @discardableResult
    func start(
        after text: String, ears: (any GatewayEars)? = nil,
        current: @escaping @MainActor () -> String = { "" }, update: @escaping @MainActor (String) -> Void
    ) -> Task<Void, Never>? {
        guard !isActive else { return nil }
        discardKeptRecording()
        settled = nil
        sending = nil
        editsWhenIn = false
        wordsLive = ears == nil ? true : nil
        listenedSince = nil
        listenedUntil = nil
        recording += 1
        let recording = recording
        prefix = text
        written = text
        heardWords = false
        levels = []
        loudest = 0
        state = .starting
        let write: @MainActor (String) -> Void = { [weak self] text in
            if let self, self.recording == recording { written = text }
            update(text)
        }
        box = (current, write)
        if let ears {
            startGateway(ears, current: current, update: write)
            return nil
        }
        throughGateway = false
        var spoken = Utterances()
        return Task { [self] in
            if let problem = await permission() {
                state = .denied(problem)
                return
            }
            // Stopped while asking, or started again since.
            guard state == .starting, self.recording == recording else { return }
            do {
                let session = try recognizer(
                    SpeechCallbacks(
                        onText: { [weak self] words, endsUtterance in
                            // Once you stop, the final words may still correct the box, if it's
                            // as dictation left it: not once it's sent or you've typed in it.
                            guard let self, self.recording == recording, isListening || current() == written
                            else { return }
                            heardWords = true
                            write(Self.merge(prefix, spoken.adding(words, endsUtterance: endsUtterance)))
                        },
                        onLevel: { [weak self] level in
                            if let self, self.recording == recording { hear(level) }
                        },
                        onEnd: { [weak self] error in
                            if let self, self.recording == recording { finish(error) }
                        }))
                self.session = session
                state = .listening
            } catch {
                state = .failed(Self.describe(error))
            }
        }
    }

    /// Stops listening. On-device keeps the words so far, which the recognizer's final ones may
    /// still correct; sending takes the box as it is (`keepingLateWords: false`). The gateway now
    /// transcribes the recording.
    func stop(keepingLateWords: Bool = true) {
        if throughGateway {
            if isListening { finishGateway() }
            return
        }
        if !keepingLateWords { recording += 1 }
        session?.stop()
        session = nil
        if isActive { land() }
    }

    /// The take's words are in. After Stop to edit, it waits for the keys (`awaitsKeys`); otherwise
    /// it ends.
    func land() {
        if editsWhenIn {
            editsWhenIn = false
            awaitsKeys = true
        } else {
            state = .idle
        }
    }

    /// The keys are up after Stop to edit: the take ends, in their animation (not `endMotion`).
    func keysUp() {
        guard awaitsKeys else { return }
        phase = .idle
    }

    /// Ends a take waiting for the keys, for what acts on it now.
    private func endWaitForKeys() {
        if awaitsKeys { state = .idle }
    }

    /// Stop, on iPhone: stops listening; once the words are in, the take waits for the keys
    /// (`awaitsKeys`). A failure, ✕, Send or leaving meanwhile ends it.
    func stopToEdit() {
        guard isListening else { return }
        editsWhenIn = true
        stop()
    }

    /// Push-to-talk, and Send while dictating: stops listening, then calls `done` once the last
    /// words are in the box: when On-device's recognizer has sent its final ones (or after
    /// `settleLimit`, if it doesn't), or when the gateway's transcript has arrived or failed.
    /// Meanwhile it's `transcribing`; `state` then says whether it failed.
    func stop(then done: @escaping @MainActor () -> Void) {
        guard isActive else { return done() }
        settled = done
        if throughGateway {
            if isListening { finishGateway() }
            return
        }
        guard let session else {
            // Still asking for permission or starting: nothing was heard. Going idle settles.
            return stop()
        }
        let recording = recording
        // Transcribing before the recognizer stops: one that ends at once, inside `stop()`, goes
        // idle and settles (`finish`), and no spinner is left behind.
        state = .transcribing
        session.stop()
        self.session = nil
        guard state == .transcribing else { return }
        let wait = settleWait
        Task { [weak self] in
            try? await Task.sleep(for: wait)
            guard let self, self.recording == recording, state == .transcribing else { return }
            state = .idle
        }
    }

    /// Send while dictating, and push-to-talk let go: stops the recording and, once its last words
    /// are in the box, calls `submit` (with `queueing`) once; pressed again meanwhile, nothing more.
    /// A failure or a refusal calls nothing: the words stay in the box, unsent. ✕ (`cancel`) and
    /// leaving drop it.
    func sendOnceHeard(queueing: Bool = false, submit: @escaping @MainActor (Bool) -> Void) {
        guard sending == nil else { return }
        endWaitForKeys()
        sending = queueing
        editsWhenIn = false
        stop { [weak self] in
            guard let self, let queueing = sending else { return }
            sending = nil
            switch state {
            case .failed, .denied: return
            // In the end's own transaction (`state`).
            default: submit(queueing)
            }
        }
    }

    /// How long push-to-talk waits for On-device's final words before it sends what it has.
    static let settleLimit: Duration = .seconds(2)

    /// Runs what `stop(then:)` was given, once.
    func settle() {
        let done = settled
        settled = nil
        done?()
    }

    /// Drops the recording, whether it's being heard or transcribed, and takes its words back out
    /// of the box if it's as dictation left it.
    func cancel() {
        endsAtOnce = endMotion != nil
        defer { endsAtOnce = false }
        ending {
            endWaitForKeys()
            settled = nil
            sending = nil
            editsWhenIn = false
            recording += 1
            if gateway != nil { dropGateway() } else { stop() }
            if let box, written != prefix, box.current() == written { box.update(prefix) }
        }
    }

    /// ✕'s end with what it does to the box (its words gone) in one transaction: at once, implicit
    /// animations too, wherever there's an `endMotion`.
    private func ending(_ body: () -> Void) {
        if endsAtOnce { withTransaction(\.disablesAnimations, true, body) } else { body() }
    }

    /// The box changed while dictation listened, and not by its words: you typed, or a message came
    /// back into it. Dictation stops rather than write over that, and the mic then adds after it.
    func boxChanged(to text: String) {
        guard isListening, text != written else { return }
        stop()
    }

    /// The box moves to another conversation or goes. Words still to come from the gateway land
    /// in the draft they were for (`update` writes to it); a problem with them is then lost.
    func leave() {
        endWaitForKeys()
        settled = nil
        sending = nil
        editsWhenIn = false
        guard throughGateway else { return stop() }
        if keptRecording {
            discardKeptRecording()
        } else {
            if isListening { finishGateway() }
            gateway?.detached = true
            gateway = nil
        }
        secondsLeft = nil
        state = .idle
    }

    /// Clears a denied or failed message.
    func dismissProblem() {
        guard !isActive else { return }
        discardKeptRecording()
        state = .idle
    }

    /// How loud the microphone is now, 0…1.
    func hear(_ level: Double) {
        guard isListening else { return }
        loudest = max(loudest, level)
        let now = ContinuousClock.now
        guard now - lastBar >= Self.barInterval else { return }
        levels.append(loudest)
        if levels.count > Self.barCount { levels.removeFirst(levels.count - Self.barCount) }
        loudest = 0
        lastBar = now
    }

    private func finish(_ error: (any Error)?) {
        session = nil
        // Stopped to edit: the recognizer's end is expected, and the keys end the take.
        if awaitsKeys { return }
        // Cancelling, or hearing nothing, isn't worth a message.
        if let error, state == .listening, !Self.isQuietEnd(error) {
            state = .failed(
                heardWords
                    ? Self.describe(error)
                    : String(
                        localized:
                            "Dictation isn't available on this device right now."))
        } else if isActive {
            state = .idle
        }
        settle()
    }

    /// The box's text with what was said after it.
    nonisolated static func merge(_ prefix: String, _ words: String) -> String {
        guard !words.isEmpty else { return prefix }
        guard !prefix.isEmpty else { return words }
        return prefix.last?.isWhitespace == true ? prefix + words : prefix + " " + words
    }

    // MARK: Permissions

    /// Asks for the microphone, and for speech recognition where Apple's recognizer runs, the first
    /// time; afterwards says what's off.
    /// The microphone, or speech recognition where Apple's recognizer runs, hasn't been asked for
    /// yet. Push-to-talk asks first instead of listening: the alerts would end the hold.
    static func permissionsUndecided(speech: Bool) -> Bool {
        if speech, SFSpeechRecognizer.authorizationStatus() == .notDetermined { return true }
        return AVAudioApplication.shared.recordPermission == .undetermined
    }

    static func permissionProblem(speech: Bool = true) async -> String? {
        RealHardware.reach(
            speech ? "speech recogniser and microphone (permissionProblem)" : "microphone (permissionProblem)")
        if speech {
            // `@Sendable`: the answer comes on a background queue, and a closure made here would
            // otherwise be main-actor isolated and stop the app when it runs there.
            let status: SFSpeechRecognizerAuthorizationStatus = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { @Sendable status in continuation.resume(returning: status) }
            }
            guard status == .authorized else {
                return String(localized: "Turn on Speech Recognition for Usual Bot in Settings › Privacy.")
            }
        }
        guard await AVAudioApplication.requestRecordPermission() else {
            return String(localized: "Turn on the microphone for Usual Bot in Settings › Privacy.")
        }
        return nil
    }

    /// Opens the privacy settings where dictation's permissions live.
    static func openSettings() {
        #if canImport(AppKit)
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") {
                NSWorkspace.shared.open(url)
            }
        #else
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        #endif
    }

    nonisolated static func isQuietEnd(_ error: any Error) -> Bool {
        let error = error as NSError
        // 216: cancelled; 1110: no speech heard; 301: request ended.
        return error.domain == "kAFAssistantErrorDomain" && [216, 301, 1110].contains(error.code)
    }

    nonisolated static func describe(_ error: any Error) -> String {
        if let error = error as? SpeechSession.Problem { return error.message }
        if let error = error as? GatewayRecording.Problem { return error.message }
        return String(localized: "Dictation stopped: \(error.localizedDescription)")
    }
}

/// Everything said in one recording. After a pause Apple's recognizer starts a new utterance and
/// its results hold only that, so the finished ones are kept here and the current one goes after.
struct Utterances {
    private var done = ""
    private var current = ""
    private var currentEnded = false

    /// The whole text, given a result's words and whether they close an utterance (the result
    /// carries `speechRecognitionMetadata`).
    mutating func adding(_ words: String, endsUtterance: Bool) -> String {
        guard !words.isEmpty else { return text }
        // The same words again, as the final result repeats the last utterance.
        guard words != current else {
            currentEnded = currentEnded || endsUtterance
            return text
        }
        if currentEnded || Self.startsOver(words, after: current) {
            done = Dictation.merge(done, current)
        }
        current = words
        currentEnded = endsUtterance
        return text
    }

    var text: String { Dictation.merge(done, current) }

    /// Words that don't revise the current utterance but begin a new one, for when the recognizer
    /// doesn't say the last one ended: much shorter, and starting with another word.
    static func startsOver(_ words: String, after current: String) -> Bool {
        guard !current.isEmpty, words.count * 2 < current.count else { return false }
        func first(_ text: String) -> String {
            String(text.split(separator: " ").first ?? "").lowercased().filter(\.isLetter)
        }
        return first(words) != first(current)
    }
}

/// What an On-device recording reports, on the main actor: its words so far and whether they close
/// an utterance, the microphone's loudness, and its end.
struct SpeechCallbacks {
    let onText: @MainActor (String, Bool) -> Void
    let onLevel: @MainActor (Double) -> Void
    let onEnd: @MainActor ((any Error)?) -> Void
}

/// An On-device recording: `SpeechSession`, or a test's fake. Not on the main actor: a type
/// conforming would be inferred to be, and `SpeechSession`'s audio callbacks, which run on the
/// audio thread, would then stop the app.
protocol SpeechRecording: AnyObject {
    /// Stops the microphone. The recognizer still reports its final words, then ends.
    func stop()
}

/// One recording: the microphone feeding the recognizer. Lives off the main actor because the
/// audio tap runs on the audio thread; its callbacks hop back to the main actor.
private final class SpeechSession: SpeechRecording, @unchecked Sendable {
    struct Problem: Error {
        let message: String
    }

    private let engine = AVAudioEngine()
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?

    init(callbacks: SpeechCallbacks) throws {
        RealHardware.reach("speech recogniser and microphone (dictation)")
        let onText = callbacks.onText
        let onLevel = callbacks.onLevel
        let onEnd = callbacks.onEnd
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else {
            throw Problem(message: String(localized: "Dictation isn't available for your language right now."))
        }
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        // On the device when it can: audio stays here and it works offline.
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition

        #if os(iOS)
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
        #endif

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0 else {
            throw Problem(message: String(localized: "No microphone is connected."))
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [request] buffer, _ in
            request.append(buffer)
            let level = MicLevel.of(buffer)
            Task { @MainActor in onLevel(level) }
        }
        engine.prepare()
        try engine.start()

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let words = result?.bestTranscription.formattedString
            let endsUtterance = result?.speechRecognitionMetadata != nil
            let ended = error != nil || result?.isFinal == true
            Task { @MainActor in
                if let words { onText(words, endsUtterance) }
                if ended { onEnd(error) }
            }
            if ended { self?.stopAudio() }
        }
    }

    func stop() {
        request.endAudio()
        task?.finish()
        stopAudio()
    }

    private func stopAudio() {
        guard engine.isRunning else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        #if os(iOS)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}

/// Why dictation can't run, under the message box, with a way to fix it.
struct DictationProblem: View {
    let message: String
    let showsSettings: Bool
    /// The gateway failed and kept the recording, where a second try can work: Try Again.
    var retry: Retry?
    let dismiss: () -> Void

    struct Retry {
        let title: String
        let hint: String
        let action: () -> Void
    }

    var body: some View {
        HStack(spacing: 10) {
            messageText
            Spacer(minLength: 0)
            if showsSettings {
                Button("Open Settings", action: Dictation.openSettings)
                    .buttonStyle(.clickable(.bordered))
                    .controlSize(.small)
            }
            if let retry {
                Button(retry.title, action: retry.action)
                    .buttonStyle(.clickable(.bordered))
                    .controlSize(.small)
                    .accessibilityHint(Text(retry.hint))
                    .testFrame(retry.title)
            }
            dismissButton
        }
        .padding(.horizontal, 8)
    }

    private var messageText: some View {
        Text(message)
            .scaledFont(size: 12.5)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var dismissButton: some View {
        Button("Dismiss", systemImage: "xmark", action: dismiss)
            .labelStyle(.iconOnly)
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.secondaryInk)
            .macTip("Dismiss", hint: false)
    }
}

/// Over the message box's field while a recording turns into words: "Transcribing…" shimmering
/// where the words will land, after what's typed. The typed words are drawn clear, so the tail
/// wraps where the field's own text does. Reduce Motion leaves it plain.
struct TranscribingTail: View {
    let text: String
    let fontSize: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { context in
            let band = Self.band(at: context.date.timeIntervalSinceReferenceDate)
            let fill = reduceMotion ? AnyShapeStyle(Theme.secondaryInk) : AnyShapeStyle(Self.fill(at: band))
            (Text(text).foregroundStyle(.clear) + Text(tail).foregroundStyle(fill))
                .scaledFont(size: fontSize)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private static let period = 1.6

    /// Where the lighter band is, from -0.4 to 1.4, `time` seconds in. It starts and ends off the
    /// words, so they rest between passes.
    static func band(at time: TimeInterval) -> Double {
        time.truncatingRemainder(dividingBy: period) / period * 1.8 - 0.4
    }

    static func fill(at band: Double) -> LinearGradient {
        LinearGradient(
            stops: [
                .init(color: Theme.secondaryInk, location: band - 0.2),
                .init(color: Theme.ink, location: band),
                .init(color: Theme.secondaryInk, location: band + 0.2),
            ], startPoint: .leading, endPoint: .trailing)
    }

    private var tail: String {
        guard !text.isEmpty else { return String(localized: "Transcribing…") }
        let word = String(localized: "transcribing…")
        return text.last?.isWhitespace == true ? word : " " + word
    }
}

/// Starts a voice call, beside the mic in an empty message box.
struct CallStartButton: View {
    let action: () -> Void

    var body: some View {
        // In the spot Send takes, so in the same colour.
        Button(action: action) {
            ComposerGlyph(systemImage: "waveform", prominent: true)
        }
        .composerGlass(prominent: true)
        .tip("Voice Call", hint: false)
        .accessibilityLabel(Text("Start a voice call"))
    }
}
