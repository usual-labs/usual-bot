import AVFoundation
import HermesKit
import Speech
import SwiftUI

/// Gateway dictation: the microphone is recorded on the device while the Bot's speech-to-text
/// hears it live, if the gateway streams; when you stop, the live words are final, or the
/// recording is uploaded. A failure keeps the recording to try again: the gateway once more on
/// iPhone, On-device on the Mac. Nothing falls back on its own: you chose where your voice goes.
extension Dictation {
    /// Gateway dictation stops by itself after this long, and transcribes what it has.
    static let limit: Duration = .seconds(600)
    /// The last seconds of `limit`, shown on the button.
    static let countdown: Double = 15

    func startGateway(
        _ ears: any GatewayEars, current: @escaping @MainActor () -> String,
        update: @escaping @MainActor (String) -> Void
    ) {
        throughGateway = true
        Task { [weak self] in
            let problem = await ears.permissionProblem()
            guard let self else { return }
            if let problem {
                state = .denied(problem)
                return
            }
            guard state == .starting else { return }  // Stopped while asking.
            let job = GatewayJob(ears: ears, prefix: prefix, current: current, update: update)
            do {
                try job.begin(
                    onLevel: { [weak self, weak job] level in
                        guard let self, let job, self.gateway === job else { return }
                        self.hear(level)
                    },
                    cantStream: { [weak self, weak job] in
                        guard let self, let job, self.gateway === job else { return }
                        self.wordsLive = false
                    })
            } catch {
                state = .failed(Self.describe(error))
                return
            }
            gateway = job
            state = .listening
            job.limit = Task { [weak self] in await self?.runDown(job) }
        }
    }

    /// Stops the microphone and turns the recording into words.
    func finishGateway() {
        guard let job = gateway else {
            state = .idle
            settle()
            return
        }
        job.limit?.cancel()
        job.end()
        secondsLeft = nil
        transcribe(job)
    }

    /// Sends a gateway failure's kept recording to the gateway again (iPhone's Try Again). The
    /// words land in the box; nothing is sent unless Send waits on them.
    func transcribeAgain() {
        guard keptRecording, let job = gateway else { return }
        keptRecording = false
        transcribe(job)
    }

    /// The recording's words from the gateway, into the box; a failure keeps the recording.
    private func transcribe(_ job: GatewayJob) {
        state = .transcribing
        job.work = Task { [weak self] in
            do {
                let words = try await job.transcript()
                job.close()
                if !Task.isCancelled { job.deliver(words) }
                guard let self, self.gateway === job else { return }
                self.gateway = nil
                self.state = .idle
                self.settle()
            } catch {
                guard let self, !Task.isCancelled, !job.detached, self.gateway === job else {
                    job.close()
                    return
                }
                job.release()
                self.keptRecording = true
                self.state = .failed(GatewayTranscriber.problem(for: error))
                self.settle()
            }
        }
    }

    /// Drops the gateway recording, whether it's being heard or transcribed (`cancel`).
    func dropGateway() {
        guard let job = gateway else { return }
        job.limit?.cancel()
        job.work?.cancel()
        job.end()
        job.close()
        gateway = nil
        secondsLeft = nil
        keptRecording = false
        state = .idle
    }

    /// Transcribes the recording the gateway couldn't, with Apple's recognizer.
    func useOnDevice() {
        guard keptRecording, let job = gateway else { return }
        keptRecording = false
        state = .transcribing
        let permission = permission
        let recognize = recognizeFile
        job.work = Task { [weak self] in
            if let problem = await permission() {
                job.close()
                guard let self, self.gateway === job else { return }
                self.gateway = nil
                self.state = .denied(problem)
                return
            }
            let outcome: Result<String, any Error>
            do {
                outcome = .success(try await recognize(job.ears.file))
            } catch {
                outcome = .failure(error)
            }
            job.close()
            if case .success(let words) = outcome, !Task.isCancelled { job.deliver(words) }
            guard let self, self.gateway === job else { return }
            self.gateway = nil
            if case .failure(let error) = outcome {
                self.state = .failed(Self.describe(error))
            } else {
                self.state = .idle
            }
        }
    }

    /// Forgets a recording kept for On-device.
    func discardKeptRecording() {
        if keptRecording, let job = gateway {
            job.close()
            gateway = nil
        }
        keptRecording = false
    }

    /// The last seconds before `limit`, then the stop.
    private func runDown(_ job: GatewayJob) async {
        try? await Task.sleep(for: Self.limit - .seconds(Self.countdown))
        guard !Task.isCancelled, gateway === job, state == .listening else { return }
        AccessibilityNotification.Announcement(String(localized: "Dictation stops in 15 seconds")).post()
        let end = ContinuousClock.now + .seconds(Self.countdown)
        while !Task.isCancelled, gateway === job, state == .listening {
            let left = ContinuousClock.now.duration(to: end)
            guard left > .zero else { break }
            secondsLeft = Double(left.components.seconds) + Double(left.components.attoseconds) / 1e18
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard !Task.isCancelled, gateway === job, state == .listening else { return }
        finishGateway()
    }

    /// The words in a recording, by Apple's recognizer: on the device when it can be.
    static func recognize(_ file: URL) async throws -> String {
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else {
            throw GatewayRecording.Problem(
                message: String(localized: "Dictation isn't available for your language right now."))
        }
        let request = SFSpeechURLRecognitionRequest(url: file)
        request.shouldReportPartialResults = false
        request.addsPunctuation = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        let answer = RecognitionAnswer()
        // Each utterance's result holds only that utterance; the callbacks come one at a time.
        nonisolated(unsafe) var spoken = Utterances()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                answer.start(continuation)
                answer.task = recognizer.recognitionTask(with: request) { result, error in
                    let text = result.map {
                        spoken.adding(
                            $0.bestTranscription.formattedString,
                            endsUtterance: $0.speechRecognitionMetadata != nil)
                    }
                    if let error {
                        // Hearing nothing is an empty transcript, not a failure.
                        if Dictation.isQuietEnd(error) {
                            answer.finish(.success(""))
                        } else {
                            answer.finish(.failure(error))
                        }
                    } else if let result, result.isFinal {
                        answer.finish(.success(text ?? ""))
                    }
                }
            }
        } onCancel: {
            answer.cancel()
        }
    }
}

/// What gateway dictation hears with: the microphone and the Bot's speech-to-text
/// (`GatewayMicrophone`), or a fake (the demo's `DemoEars`, the tests').
@MainActor
protocol GatewayEars: AnyObject {
    /// What stops it listening (the microphone is off for the app), asked before `begin`.
    func permissionProblem() async -> String?
    /// Starts hearing: live words, where the gateway streams them, go to `onWords`.
    func begin(onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void)
        throws
    /// The same, and `cantStream` hears, before any live words, that none will come.
    func begin(
        onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
        cantStream: @escaping @MainActor () -> Void) throws
    /// Stops the microphone; the recording is complete.
    func end()
    /// The live words if the stream gave them, else the uploaded recording's. Empty: nothing heard.
    func transcript() async throws -> String
    /// The recording, for On-device to try.
    var file: URL { get }
    /// Lets the gateway's model go.
    func release()
    /// Done with the recording: the stream, the lease and the file go.
    func close()
}

extension GatewayEars {
    func begin(
        onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
        cantStream: @escaping @MainActor () -> Void
    ) throws {
        try begin(onWords: onWords, onLevel: onLevel)
    }
}

/// The microphone, recorded on the device and heard by `profile`'s speech-to-text on the gateway.
@MainActor
final class GatewayMicrophone: GatewayEars {
    let transcriber: GatewayTranscriber
    let profile: String?
    /// Lets the gateway load its local model while you speak (`stt-lease`).
    private let lease = "usualbot:dictation:\(UUID().uuidString)"
    private var stream: TranscriptionStream?
    private var recording: GatewayRecording?
    private(set) var file = URL(filePath: "/dev/null")
    private var leased = false

    init(transcriber: GatewayTranscriber, profile: String?) {
        self.transcriber = transcriber
        self.profile = profile
    }

    func permissionProblem() async -> String? { await Dictation.permissionProblem(speech: false) }

    func begin(onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void)
        throws
    {
        try begin(onWords: onWords, onLevel: onLevel, cantStream: {})
    }

    /// Opens the stream and starts the microphone.
    func begin(
        onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
        cantStream: @escaping @MainActor () -> Void
    ) throws {
        let stream = transcriber.stream(profile: profile, onPartial: onWords, cantStream: cantStream)
        do {
            let recording = try GatewayRecording(onPCM: { stream.push($0) }, onLevel: onLevel)
            self.stream = stream
            self.recording = recording
            file = recording.file
        } catch {
            stream.cancel()
            throw error
        }
        transcriber.warmUp(lease, active: true, profile: profile)
        leased = true
    }

    func end() {
        recording?.stop()
    }

    func transcript() async throws -> String {
        if let words = await stream?.finish() { return words }
        try Task.checkCancellation()
        // Stopped as it started: nothing to hear.
        guard let recording, recording.seconds >= 0.3 else { return "" }
        let audio = try Data(contentsOf: file)
        guard audio.count <= GatewayTranscriber.maxUploadBytes else {
            throw GatewayRecording.Problem(message: String(localized: "That recording is too long for the gateway."))
        }
        return try await transcriber.transcribe(audio, mimeType: GatewayRecording.mimeType, profile: profile)
    }

    func release() {
        guard leased else { return }
        leased = false
        transcriber.warmUp(lease, active: false, profile: profile)
    }

    func close() {
        stream?.cancel()
        release()
        try? FileManager.default.removeItem(at: file)
    }
}

/// One gateway recording and where its words go. `detached` once the box has moved on: the
/// words still go to the draft they were for, and nothing is shown.
@MainActor
final class GatewayJob {
    let ears: any GatewayEars
    private let prefix: String
    private let current: @MainActor () -> String
    private let update: @MainActor (String) -> Void
    /// The box as the live words last left it, if any came: the final words replace them.
    private var shown: String?
    var detached = false
    var limit: Task<Void, Never>?
    var work: Task<Void, Never>?

    init(
        ears: any GatewayEars, prefix: String, current: @escaping @MainActor () -> String,
        update: @escaping @MainActor (String) -> Void
    ) {
        self.ears = ears
        self.prefix = prefix
        self.current = current
        self.update = update
    }

    /// Starts hearing; live words go in the box while it's as they last left it.
    func begin(onLevel: @escaping @MainActor (Double) -> Void, cantStream: @escaping @MainActor () -> Void) throws {
        try ears.begin(
            onWords: { [weak self] words in
                guard let self, !words.isEmpty,
                    let text = Self.showing(words, prefix: prefix, now: current(), shown: shown)
                else { return }
                shown = text
                update(text)
            }, onLevel: onLevel, cantStream: cantStream)
    }

    func end() { ears.end() }
    func transcript() async throws -> String { try await ears.transcript() }
    func release() { ears.release() }
    func close() { ears.close() }

    /// The box with the live words after `prefix`, while it's as they last left it. Typed in since,
    /// it's `nil`: they'd write over that, and the final words go after the typing instead.
    nonisolated static func showing(_ words: String, prefix: String, now: String, shown: String?) -> String? {
        guard now == shown ?? prefix else { return nil }
        return Dictation.merge(prefix, words)
    }

    /// Puts the words in the box.
    func deliver(_ words: String) {
        if let text = Self.placing(words, prefix: prefix, now: current(), shown: shown) { update(text) }
    }

    /// The box with the final words: in place of the live ones, which followed `prefix`, with
    /// anything typed after them still after them; else after what's in it `now`, typing since you
    /// stopped included. `nil` when nothing was heard, or you typed among the live words.
    nonisolated static func placing(_ words: String, prefix: String, now: String, shown: String?) -> String? {
        guard !words.isEmpty else { return nil }
        guard let shown else { return Dictation.merge(now, words) }
        guard now.hasPrefix(shown) else { return nil }
        let typed = now.dropFirst(shown.count)
        // A longer last word was typed into the live words, not after them.
        if let first = typed.first, first.isLetter || first.isNumber { return nil }
        return Dictation.merge(prefix, words) + typed
    }
}

/// One answer from a recognition task, which can call back more than once and on any thread.
private final class RecognitionAnswer: @unchecked Sendable {
    // @unchecked: every field is behind `lock`.
    private let lock = NSLock()
    private var continuation: CheckedContinuation<String, any Error>?
    private var _task: SFSpeechRecognitionTask?
    private var cancelled = false

    var task: SFSpeechRecognitionTask? {
        get { lock.withLock { _task } }
        set {
            let cancel = lock.withLock {
                _task = newValue
                return cancelled
            }
            if cancel { newValue?.cancel() }
        }
    }

    func start(_ continuation: CheckedContinuation<String, any Error>) {
        lock.withLock { self.continuation = continuation }
    }

    func finish(_ result: Result<String, any Error>) {
        let continuation = lock.withLock {
            defer { self.continuation = nil }
            return self.continuation
        }
        continuation?.resume(with: result)
    }

    func cancel() {
        let task = lock.withLock {
            cancelled = true
            return _task
        }
        task?.cancel()
        finish(.failure(CancellationError()))
    }
}
