import AVFoundation
import Foundation
import HermesKit

/// The microphone a dictation recording taps. Production wraps `AVAudioEngine`; a test hands a
/// fake, so a restart can be checked with no device and no real clock.
protocol MicInput: AnyObject {
    var isRunning: Bool { get }
    func outputFormat() -> AVAudioFormat
    func installTap(
        bufferSize: AVAudioFrameCount, format: AVAudioFormat,
        receive: @escaping (AVAudioPCMBuffer) -> Void)
    func removeTap()
    func prepare()
    func start() throws
    func stop()
}

/// The engine's input node, as dictation has always used it.
final class EngineMicInput: MicInput {
    let engine: AVAudioEngine

    init(engine: AVAudioEngine = AVAudioEngine()) {
        self.engine = engine
    }

    var isRunning: Bool { engine.isRunning }

    func outputFormat() -> AVAudioFormat { engine.inputNode.outputFormat(forBus: 0) }

    func installTap(
        bufferSize: AVAudioFrameCount, format: AVAudioFormat,
        receive: @escaping (AVAudioPCMBuffer) -> Void
    ) {
        engine.inputNode.installTap(onBus: 0, bufferSize: bufferSize, format: format) { buffer, _ in
            receive(buffer)
        }
    }

    func removeTap() { engine.inputNode.removeTap(onBus: 0) }

    func prepare() { engine.prepare() }

    func start() throws { try engine.start() }

    func stop() { engine.stop() }
}

/// Taps a recording's input, and starts it again when buffers stop, as a call does (`CallAudio`,
/// `MicWatch`). The engine stops itself when the route changes; nothing else tells the tap.
final class RecordingMic: @unchecked Sendable {
    struct Problem: Error {
        let message: String
    }

    private let input: any MicInput
    private let bufferSize: AVAudioFrameCount
    private let clock: () -> TimeInterval
    private let lock = NSLock()
    private var watch: MicWatch
    private var receive: ((AVAudioPCMBuffer, AVAudioFormat) -> Void)?
    private var stopped = false
    private var interruption: NSObjectProtocol?
    /// The session token from the last successful activate. Only this recording may deactivate.
    private var sessionToken = 0
    /// The format the tap was last installed with.
    private(set) var tappedFormat: AVAudioFormat?
    /// Whether the input is still running, as `main`'s `engine.isRunning` guard asked.
    var isRunning: Bool { input.isRunning }
    /// The token this recording holds, for a stop that must not deactivate a newer recording.
    var ownedSession: Int { lock.withLock { sessionToken } }

    init(
        input: any MicInput, bufferSize: AVAudioFrameCount, at time: TimeInterval,
        clock: @escaping () -> TimeInterval
    ) {
        self.input = input
        self.bufferSize = bufferSize
        self.clock = clock
        watch = MicWatch(at: time)
    }

    static var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    /// Sets the session up on iPhone, taps the input in its current format and starts.
    func start(receive: @escaping (AVAudioPCMBuffer, AVAudioFormat) -> Void) throws {
        lock.withLock { self.receive = receive }
        watchInterruptions()
        try tapAndStart()
    }

    /// `false` once starting again keeps failing: the recording should end.
    func keepListening() -> Bool {
        let ended = lock.withLock { stopped }
        if ended { return true }
        // A call or Siri: do not spend the three restarts while the interruption lasts.
        if DictationSession.interrupted { return true }
        let running = input.isRunning
        let action = lock.withLock { watch.check(running: running, at: clock()) }
        switch action {
        case .fine:
            return true
        case .giveUp:
            return false
        case .restart:
            Diagnostics.note("dictation.restart")
            try? restart()
            return true
        }
    }

    func stop() {
        lock.withLock { stopped = true }
        if input.isRunning { input.stop() }
        input.removeTap()
        if let interruption { NotificationCenter.default.removeObserver(interruption) }
        interruption = nil
    }

    /// iPhone: a call or Siri. The watch holds while the interruption notification says began.
    private func watchInterruptions() {
        #if os(iOS)
            guard interruption == nil else { return }
            interruption = NotificationCenter.default.addObserver(
                forName: AVAudioSession.interruptionNotification, object: nil, queue: nil
            ) { note in
                let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                if type == AVAudioSession.InterruptionType.began.rawValue {
                    DictationSession.interrupted = true
                } else if type == AVAudioSession.InterruptionType.ended.rawValue {
                    DictationSession.interrupted = false
                }
            }
        #endif
    }

    private func heard() {
        lock.withLock { watch.heardBuffer(at: clock()) }
    }

    private func restart() throws {
        input.stop()
        input.removeTap()
        try tapAndStart()
    }

    private func tapAndStart() throws {
        let token = try DictationSession.activate()
        lock.withLock { sessionToken = token }
        let format = input.outputFormat()
        guard format.channelCount > 0, format.sampleRate > 0 else {
            throw Problem(message: String(localized: "No microphone is connected."))
        }
        input.installTap(bufferSize: bufferSize, format: format) { [weak self] buffer in
            guard let self else { return }
            self.heard()
            let receive = self.lock.withLock { self.receive }
            receive?(buffer, format)
        }
        tappedFormat = format
        input.prepare()
        do {
            try input.start()
        } catch {
            input.removeTap()
            throw error
        }
    }
}
