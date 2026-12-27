import AVFoundation
import HelperCore
import Speech

/// The Mac's own ears, for dictation and calls "On this Mac". The page keeps the microphone and the
/// speakers, as it does for the gateway's speech, so its echo cancelling covers both and macOS asks
/// for the microphone once; what's here and in `MacVoice` is what Chromium has no way to.
@MainActor
final class MacSpeech {
    private struct Hearing {
        let request: SFSpeechAudioBufferRecognitionRequest
        let task: SFSpeechRecognitionTask
    }

    private var hearings: [Int: Hearing] = [:]
    /// The recognizer of the last hearing: a call hears in one language, turn after turn.
    private var recognizer: SFSpeechRecognizer?
    private var recognizerLanguage: String?
    private let send: (Reply) -> Void
    private let format = AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1)!

    init(send: @escaping (Reply) -> Void) {
        self.send = send
    }

    /// macOS ends a program that asks without saying what for, so without the words it isn't asked.
    /// They're the app's: this program sits inside it, and its bundle is the app's.
    static let hears = Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription") != nil

    /// What Settings and a call's settings choose from.
    static func lists() -> Reply {
        var reply = Reply(ok: true)
        reply.language = Locale.current.identifier(.bcp47)
        reply.languages = SFSpeechRecognizer.supportedLocales()
            .map { locale in
                SpeechLanguage(
                    tag: locale.identifier(.bcp47),
                    name: Locale.current.localizedString(forIdentifier: locale.identifier) ?? locale.identifier)
            }
            .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
        reply.voices = SpeechVoice.ordered(MacVoice.installed)
        return reply
    }

    // MARK: Permission

    static func status() -> Reply {
        var reply = Reply(ok: true)
        reply.speech = hears ? name(SFSpeechRecognizer.authorizationStatus()) : "denied"
        return reply
    }

    /// Asks the first time, and answers once the person has.
    static func ask() async -> Reply {
        guard hears else { return Reply(ok: false, why: "refused") }
        if SFSpeechRecognizer.authorizationStatus() == .notDetermined { await request() }
        return status()
    }

    /// Off the main actor: macOS answers on a queue of its own.
    private nonisolated static func request() async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            SFSpeechRecognizer.requestAuthorization { @Sendable _ in done.resume() }
        }
    }

    private static func name(_ status: SFSpeechRecognizerAuthorizationStatus) -> String {
        switch status {
        case .authorized: "allowed"
        case .notDetermined: "undecided"
        default: "denied"
        }
    }

    // MARK: Hearing

    /// Starts one recognition, fed by `sound` until `finish` or `stop`.
    func hear(_ token: Int, language: String?, onDevice: Bool) -> Reply {
        guard Self.hears, SFSpeechRecognizer.authorizationStatus() == .authorized else {
            return Reply(ok: false, why: "permission")
        }
        stopHearing(token)
        if recognizer == nil || recognizerLanguage != language {
            recognizer =
                language.flatMap { SFSpeechRecognizer(locale: Locale(identifier: $0)) }
                ?? (language == nil ? SFSpeechRecognizer() : nil)
            recognizerLanguage = language
        }
        guard let recognizer, recognizer.isAvailable else { return Reply(ok: false, why: "nothing") }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.requiresOnDeviceRecognition = onDevice && recognizer.supportsOnDeviceRecognition
        let task = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
            var event = Reply(event: "words")
            event.token = token
            event.words = result?.bestTranscription.formattedString
            if result?.speechRecognitionMetadata != nil { event.endsUtterance = true }
            if let error = error as NSError? {
                event.domain = error.domain
                event.code = error.code
                event.reason = error.localizedDescription
            }
            if error != nil || result?.isFinal == true { event.ended = true }
            let heard = event
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.heard(heard, token) } }
        }
        hearings[token] = Hearing(request: request, task: task)
        var reply = Reply(ok: true)
        // Whether what's said stays on the Mac, for the diagnostics.
        reply.step = request.requiresOnDeviceRecognition ? "mac" : "apple"
        return reply
    }

    private func heard(_ event: Reply, _ token: Int) {
        guard hearings[token] != nil else { return }
        if event.ended == true { hearings[token] = nil }
        send(event)
    }

    func sound(_ token: Int, _ pcm: Data) {
        guard let hearing = hearings[token] else { return }
        let samples = PCM16.floats(pcm)
        guard !samples.isEmpty,
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count))
        else { return }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        buffer.floatChannelData![0].update(from: samples, count: samples.count)
        hearing.request.append(buffer)
    }

    /// No more sound: the last words come once more, with `ended`.
    func finishHearing(_ token: Int) {
        hearings[token]?.request.endAudio()
        hearings[token]?.task.finish()
    }

    func stopHearing(_ token: Int) {
        hearings.removeValue(forKey: token)?.task.cancel()
    }
}
