import Foundation
import Synchronization
import Testing

@testable import UsualUI

/// What the call bar can do while a call's audio is still starting, and the order every call's
/// audio starts and stops in: the two places a mistake keeps the microphone on or hearing.
@MainActor struct CallMicrophoneTests {
    /// What happened on the audio queue, in order.
    final class Log: Sendable {
        private let lines = Mutex<[String]>([])
        func add(_ line: String) { lines.withLock { $0.append(line) } }
        var all: [String] { lines.withLock { $0 } }
    }

    final class FakeAudio: Sendable {
        let name: String
        let mute: MuteSwitch
        init(_ name: String, mute: MuteSwitch) {
            self.name = name
            self.mute = mute
        }
        /// What the tap would do with the next buffer.
        var hearsYou: Bool { !mute.isOn }
    }

    /// A start held until the test lets it go.
    final class Held: Sendable {
        let entered = DispatchSemaphore(value: 0)
        let release = DispatchSemaphore(value: 0)
    }

    private let log = Log()

    private func microphone(
        _ name: String, queue: DispatchQueue, held: Held? = nil, slowStop: Held? = nil
    ) -> CallMicrophone<FakeAudio> {
        CallMicrophone(
            queue: queue,
            make: { [log] mute in
                held?.entered.signal()
                held?.release.wait()
                log.add("start \(name)")
                return FakeAudio(name, mute: mute)
            },
            shut: { [log] audio in
                log.add("stopping \(audio.name)")
                slowStop?.release.wait()
                log.add("stopped \(audio.name)")
            })
    }

    /// Waits off the main actor, so the start in flight can reach the queue.
    private func waitUntilEntered(_ held: Held) async {
        await withCheckedContinuation { continuation in
            DispatchQueue.global().async {
                held.entered.wait()
                continuation.resume()
            }
        }
    }

    /// Everything queued so far has run.
    private func drain(_ queue: DispatchQueue) async {
        await withCheckedContinuation { continuation in queue.async { continuation.resume() } }
    }

    @Test func muteTappedWhileTheAudioStartsReachesIt() async throws {
        let queue = DispatchQueue(label: "test.mute")
        let held = Held()
        let mic = microphone("A", queue: queue, held: held)
        let starting = Task { try await mic.start() }
        await waitUntilEntered(held)
        mic.muted = true
        held.release.signal()
        let audio = try #require(try await starting.value)
        #expect(!audio.hearsYou)
        mic.muted = false
        #expect(audio.hearsYou)
    }

    @Test func unmuteTappedWhileTheAudioStartsReachesIt() async throws {
        let queue = DispatchQueue(label: "test.unmute")
        let held = Held()
        let mic = microphone("A", queue: queue, held: held)
        mic.muted = true
        let starting = Task { try await mic.start() }
        await waitUntilEntered(held)
        mic.muted = false
        held.release.signal()
        let audio = try #require(try await starting.value)
        #expect(audio.hearsYou)
    }

    /// Hung up before the audio was up: it's stopped as soon as it's made, and never kept.
    @Test func aHangUpWhileTheAudioStartsStopsIt() async throws {
        let queue = DispatchQueue(label: "test.hangup")
        let held = Held()
        let mic = microphone("A", queue: queue, held: held)
        let starting = Task { try await mic.start() }
        await waitUntilEntered(held)
        mic.end()
        held.release.signal()
        #expect(try await starting.value == nil)
        #expect(mic.audio == nil)
        await drain(queue)
        #expect(log.all == ["start A", "stopping A", "stopped A"])
    }

    /// A new engine or a call right after one ends: the second call's audio starts only once the
    /// first one's has stopped.
    @Test func theNextCallStartsAfterTheLastOneStopped() async throws {
        let queue = DispatchQueue(label: "test.order")
        let slowStop = Held()
        let first = microphone("A", queue: queue, slowStop: slowStop)
        _ = try #require(try await first.start())
        first.end()
        let second = microphone("B", queue: queue)
        let starting = Task { try await second.start() }
        // sleep-ok: nothing happens to wait for; B's start must not run while A's stop is held.
        try await Task.sleep(for: .milliseconds(50))
        #expect(!log.all.contains("start B"))
        slowStop.release.signal()
        _ = try #require(try await starting.value)
        #expect(log.all == ["start A", "stopping A", "stopped A", "start B"])
    }
}
