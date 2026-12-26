import AVFoundation

/// The microphone for gateway dictation: a 16 kHz mono AAC file for uploading, and the same
/// audio as 16-bit PCM for the live stream. Lives off the main actor because the audio tap runs
/// on the audio thread.
final class GatewayRecording: @unchecked Sendable {
    // @unchecked: the file is written on the audio thread and closed from the main actor, under `lock`.
    struct Problem: Error {
        let message: String
    }

    static let mimeType = "audio/m4a"
    static var sessionChoice: DictationSessionChoice { DictationSession.choice }

    /// Where the recording is, until whoever finishes with it deletes it.
    let file: URL
    private let mic: RecordingMic
    private let lock = NSLock()
    private var output: AVAudioFile?
    private var frames = 0
    private var stopped = false
    private var converter: AVAudioConverter?
    private var converterFrom: AVAudioFormat?
    private let target: AVAudioFormat
    #if os(iOS)
        /// The session as it was: `MediaPlayback` leaves a `.record` session alone, so one left
        /// behind would keep playback and Read Aloud silent.
        private let category: AVAudioSession.Category
        private let mode: AVAudioSession.Mode
        private let options: AVAudioSession.CategoryOptions
    #endif

    /// How much has been recorded.
    var seconds: Double { lock.withLock { Double(frames) / 16_000 } }

    /// The format the tap last used, for tests of a restart.
    var tappedFormat: AVAudioFormat? { mic.tappedFormat }

    convenience init(
        onPCM: @escaping @Sendable (Data) -> Void, onLevel: @escaping @MainActor (Double) -> Void
    ) throws {
        RealHardware.reach("microphone (GatewayRecording)")
        try self.init(onPCM: onPCM, onLevel: onLevel, input: EngineMicInput(), clock: { RecordingMic.now })
    }

    /// A recording against a fake input, for tests: no microphone.
    convenience init(
        testing onPCM: @escaping @Sendable (Data) -> Void,
        onLevel: @escaping @MainActor (Double) -> Void,
        input: any MicInput, clock: @escaping () -> TimeInterval
    ) throws {
        try self.init(onPCM: onPCM, onLevel: onLevel, input: input, clock: clock)
    }

    private init(
        onPCM: @escaping @Sendable (Data) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
        input: any MicInput, clock: @escaping () -> TimeInterval
    ) throws {
        file = FileManager.default.temporaryDirectory.appending(path: "dictation-\(UUID().uuidString).m4a")
        #if os(iOS)
            let audio = AVAudioSession.sharedInstance()
            (category, mode, options) = (audio.category, audio.mode, audio.categoryOptions)
        #endif
        guard
            let target = AVAudioFormat(
                commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)
        else {
            throw Problem(message: String(localized: "No microphone is connected."))
        }
        self.target = target
        mic = RecordingMic(input: input, bufferSize: 4096, at: clock(), clock: clock)
        do {
            output = try AVAudioFile(
                forWriting: file,
                settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1],
                commonFormat: .pcmFormatFloat32, interleaved: false)
        } catch {
            stop()
            throw error
        }
        do {
            try mic.start { [weak self] buffer, format in
                let level = MicLevel.of(buffer)
                Task { @MainActor in onLevel(level) }
                self?.take(buffer, format: format, onPCM: onPCM)
            }
        } catch {
            stop()
            try? FileManager.default.removeItem(at: file)
            throw error
        }
        let format = input.outputFormat()
        guard format.channelCount > 0, AVAudioConverter(from: format, to: target) != nil else {
            stop()
            try? FileManager.default.removeItem(at: file)
            throw Problem(message: String(localized: "No microphone is connected."))
        }
    }

    /// `false` once starting again keeps failing: the recording up to then is kept.
    func keepListening() -> Bool { mic.keepListening() }

    /// Stops the microphone and finishes the file. Also after iOS stopped the engine itself (a call,
    /// or the app leaving the screen): the session still goes back to how it was.
    func stop() {
        let first = lock.withLock {
            defer { stopped = true }
            return !stopped
        }
        if first {
            let token = mic.ownedSession
            mic.stop()
            DictationSession.deactivate(ifOwned: token)
            #if os(iOS)
                if !DictationSession.held {
                    try? AVAudioSession.sharedInstance().setCategory(
                        category, mode: mode, options: options)
                }
            #endif
        }
        lock.withLock {
            output?.close()
            output = nil
        }
    }

    /// Converts with a converter for this buffer's format, so a restart after a route change
    /// still writes 16 kHz mono.
    private func take(
        _ buffer: AVAudioPCMBuffer, format: AVAudioFormat, onPCM: @escaping @Sendable (Data) -> Void
    ) {
        let converted: AVAudioPCMBuffer? = lock.withLock {
            if converterFrom != format {
                converter = AVAudioConverter(from: format, to: target)
                converterFrom = format
            }
            guard let converter else { return nil }
            return Self.convert(buffer, with: converter, to: target)
        }
        guard let converted else { return }
        lock.withLock {
            try? output?.write(from: converted)
            frames += Int(converted.frameLength)
        }
        onPCM(Self.pcm16(converted))
    }

    static func convert(
        _ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to target: AVAudioFormat
    ) -> AVAudioPCMBuffer? {
        let ratio = target.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return nil }
        var supplied = false
        var error: NSError?
        converter.convert(to: converted, error: &error) { _, status in
            if supplied {
                status.pointee = .noDataNow
                return nil
            }
            supplied = true
            status.pointee = .haveData
            return buffer
        }
        return error == nil && converted.frameLength > 0 ? converted : nil
    }

    /// Mono float samples as 16-bit little-endian PCM, which the transcribe stream takes.
    static func pcm16(_ buffer: AVAudioPCMBuffer) -> Data {
        guard let samples = buffer.floatChannelData?[0] else { return Data() }
        var data = Data(capacity: Int(buffer.frameLength) * 2)
        for index in 0..<Int(buffer.frameLength) {
            let value = Int16(max(-1, min(1, samples[index])) * Float(Int16.max))
            withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
        }
        return data
    }
}

/// How loud the microphone is, for the mic button's ring.
enum MicLevel {
    /// Loudness of one buffer, 0…1, from its RMS in decibels (−50 dB is silence).
    static func of(_ buffer: AVAudioPCMBuffer) -> Double {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for index in 0..<count { sum += samples[index] * samples[index] }
        let decibels = 20 * log10(max(sqrt(sum / Float(count)), 0.000_01))
        return Double(min(max((decibels + 50) / 50, 0), 1))
    }
}
