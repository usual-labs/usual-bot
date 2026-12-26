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

    /// The format the tap last used, for tests of a restart.
    var tappedFormat: AVAudioFormat? { mic.tappedFormat }

    func stop() {
        request.endAudio()
        task?.finish()
        stopAudio()
    }

    func keepListening() -> Bool {
        if mic.keepListening() { return true }
        stopAudio()
        return false
    }

    private func startMic(onLevel: @escaping @MainActor (Double) -> Void) throws {
        let request = request
        try mic.start { buffer, _ in
            request.append(buffer)
            let level = MicLevel.of(buffer)
            Task { @MainActor in onLevel(level) }
        }
    }

    private func stopAudio() {
        mic.stop()
        DictationSession.deactivateNotifyingOthers()
    }
}
