import Foundation
import Synchronization

/// Whether a call is muted, shared by the call on the main actor and its audio on the tap's
/// thread: the audio reads it for every buffer, so there's no moment it hasn't heard a change.
final class MuteSwitch: Sendable {
    private let state = Mutex(false)

    var isOn: Bool {
        get { state.withLock { $0 } }
        set { state.withLock { $0 = newValue } }
    }
}

/// Where every call's audio starts and stops, one after the other. Off the main thread: turning
/// on echo cancellation and the audio session there made a call's bar appear late and froze the
/// menu that started it (December 2026). One after the other: a call's stop deactivating the
/// session after the next call's start would leave that call deaf, and a start finishing after
/// its call's stop would leave the microphone on.
enum CallAudioQueue {
    static let shared = DispatchQueue(label: "UsualBot.CallAudio", qos: .userInitiated)
}

/// One call's audio, started and stopped on `CallAudioQueue`. The bar is live while the audio
/// starts, so what the bar can change meanwhile is settled here: mute is the call's own switch,
/// which the audio is made with (`muted`), and a hang-up before the audio is up stops it as soon
/// as it's made (`end`).
@MainActor final class CallMicrophone<Audio: Sendable> {
    private let mute = MuteSwitch()
    private(set) var audio: Audio?
    private var ended = false
    private let queue: DispatchQueue
    private let make: @Sendable (MuteSwitch) throws -> Audio
    private let shut: @Sendable (Audio) -> Void

    /// `make` starts the audio with the call's mute; `shut` stops it. Both run on `queue`.
    init(
        queue: DispatchQueue = CallAudioQueue.shared, make: @escaping @Sendable (MuteSwitch) throws -> Audio,
        shut: @escaping @Sendable (Audio) -> Void
    ) {
        self.queue = queue
        self.make = make
        self.shut = shut
    }

    var muted: Bool {
        get { mute.isOn }
        set { mute.isOn = newValue }
    }

    /// The audio, or `nil` when the call ended while it started: it's stopped then, never kept.
    func start() async throws -> Audio? {
        let (make, mute) = (make, mute)
        let audio = try await withCheckedThrowingContinuation { continuation in
            queue.async { continuation.resume(with: Result { try make(mute) }) }
        }
        guard !ended else {
            queue.async { [shut] in shut(audio) }
            return nil
        }
        self.audio = audio
        return audio
    }

    /// Stops the audio, now or as soon as it's made. Listening stops at once: the switch is on.
    func end() {
        ended = true
        mute.isOn = true
        guard let audio else { return }
        self.audio = nil
        queue.async { [shut] in shut(audio) }
    }
}
