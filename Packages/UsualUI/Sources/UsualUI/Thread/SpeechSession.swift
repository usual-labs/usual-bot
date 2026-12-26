import AVFoundation
import Foundation
import Speech

/// One recording: the microphone feeding the recognizer. Lives off the main actor because the
/// audio tap runs on the audio thread; its callbacks hop back to the main actor.
final class SpeechSession: SpeechRecording, @unchecked Sendable {
    struct Problem: Error {
        let message: String
    }

    static var sessionChoice: DictationSessionChoice { DictationSession.choice }

    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?
    private let mic: RecordingMic
    /// The format the request first heard. A later tap is converted to it.
    private var requestFormat: AVAudioFormat?
    private var converter: AVAudioConverter?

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

        mic = RecordingMic(
            input: EngineMicInput(), bufferSize: 1024, at: RecordingMic.now, clock: { RecordingMic.now })
        try startMic(onLevel: onLevel)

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

    /// A recording against a fake input, for tests: no recognizer, no session, no microphone.
    init(
        testing callbacks: SpeechCallbacks, input: any MicInput, clock: @escaping () -> TimeInterval
    ) throws {
        let onLevel = callbacks.onLevel
        mic = RecordingMic(input: input, bufferSize: 1024, at: clock(), clock: clock)
        try startMic(onLevel: onLevel)
    }

    /// Tests of a format change: the format the request started with, and the last buffer fed.
    var fedFormat: AVAudioFormat? { requestFormat }
    private(set) var lastFedFormat: AVAudioFormat?

    /// The format the tap last used, for tests of a restart.
    var tappedFormat: AVAudioFormat? { mic.tappedFormat }

    func stop() {
        request.endAudio()
        task?.finish()
        releaseAudio()
    }

    /// The recognizer's late finished callback, for tests of a stop then a new start.
    func deliverLateFinish() { stopAudio() }

    func keepListening() -> Bool {
        if mic.keepListening() { return true }
        releaseAudio()
        return false
    }

    private func startMic(onLevel: @escaping @MainActor (Double) -> Void) throws {
        let request = request
        try mic.start { [weak self] buffer, format in
            guard let self, let fed = self.feed(buffer, format: format) else { return }
            self.lastFedFormat = fed.format
            request.append(fed)
            let level = MicLevel.of(fed)
            Task { @MainActor in onLevel(level) }
        }
        requestFormat = mic.tappedFormat
    }

    /// Converts a new tap format to the one the request started with, so a Mac input change
    /// does not feed the recognizer a format it did not start on.
    private func feed(_ buffer: AVAudioPCMBuffer, format: AVAudioFormat) -> AVAudioPCMBuffer? {
        if requestFormat == nil { requestFormat = format }
        guard let started = requestFormat,
            format.sampleRate != started.sampleRate || format.channelCount != started.channelCount
        else { return buffer }
        if converter?.inputFormat.sampleRate != format.sampleRate
            || converter?.inputFormat.channelCount != format.channelCount
        {
            converter = AVAudioConverter(from: format, to: started)
        }
        guard let converter,
            let converted = GatewayRecording.convert(buffer, with: converter, to: started)
        else { return nil }
        return converted
    }

    /// As `main`: a late finished callback after Stop finds the engine already stopped.
    private func stopAudio() {
        guard mic.isRunning else { return }
        releaseAudio()
    }

    private func releaseAudio() {
        let token = mic.ownedSession
        mic.stop()
        DictationSession.deactivate(ifOwned: token)
    }
}
