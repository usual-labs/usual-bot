import Observation
import Testing

@testable import HermesKit
@testable import UsualUI

/// Ending a call while it is still connecting: nothing may start or keep a microphone after the
/// hang-up, and a new call on the same session must still be able to begin.
@MainActor struct CallSessionHangUpTests {
    /// A wait the test opens when it chooses; no wall-clock sleep and no yield spin.
    @MainActor final class Gate {
        private var waiting: CheckedContinuation<Void, Never>?
        private var entered: CheckedContinuation<Void, Never>?
        func wait() async {
            await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                waiting = continuation
                entered?.resume()
                entered = nil
            }
        }
        /// Suspends until something is in `wait`, then returns without polling.
        func awaitEntered() async {
            if waiting != nil { return }
            await withCheckedContinuation { entered = $0 }
        }
        func open() {
            waiting?.resume()
            waiting = nil
        }
    }

    /// A call engine that never reaches real hardware. Its `start` can wait, and — like GPT-Live
    /// after the permission prompt — it may open the microphone after an `end` that already ran
    /// mid-start. `end` always silences, so CallSession's `end` after a late start clears the mic.
    @MainActor @Observable final class FakeEngine: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase = .starting
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var starts = 0
        private(set) var microphoneOpen = false
        private let startGate: Gate?

        init(chat: String = "forge", startGate: Gate? = nil) {
            thread = ChatThread(contactID: chat) { nil }
            self.startGate = startGate
        }

        func start() async {
            starts += 1
            if let startGate { await startGate.wait() }
            // After hang-up's `end`, phase is `.ended`; the mic still comes on (LiveCall loads its
            // page after the permission wait with no phase check, and WebRTC takes the mic).
            microphoneOpen = true
            if phase == .starting { phase = .listening }
        }

        func end() {
            // Always silence: a late `start` after hang-up must not keep the mic when CallSession
            // (or hang-up) calls `end` again.
            phase = .ended
            microphoneOpen = false
        }
    }

    private func session(
        statusGate: Gate? = nil, startGate: Gate? = nil, choice: String = "gpt-live",
        make: @escaping () -> FakeEngine
    ) -> CallSession {
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { choice }
        if let statusGate {
            session.hooks.liveStatus = {
                await statusGate.wait()
                return VoiceLiveStatus(mode: "gpt-live", available: true)
            }
        }
        session.hooks.engine = { _ in make() }
        return session
    }

    private func atRest(_ session: CallSession, engines: [FakeEngine]) {
        #expect(session.isOver)
        #expect(engines.allSatisfy { !$0.microphoneOpen })
        #expect(engines.allSatisfy { $0.phase != .listening })
        #expect(session.call.phase == .ended || engines.allSatisfy { $0.starts == 0 })
    }

    /// Hang up while the gateway is still answering whether GPT-Live can run.
    @Test func endingWhileTheGatewayAnswersStartsNoEngineAndNoMicrophone() async {
        let status = Gate()
        var made: [FakeEngine] = []
        let session = session(statusGate: status) {
            let engine = FakeEngine()
            made.append(engine)
            return engine
        }
        let begun = Task { await session.begin() }
        await status.awaitEntered()
        #expect(session.hangUp() == nil)
        status.open()
        _ = await begun.value
        #expect(made.isEmpty || made.allSatisfy { $0.starts == 0 })
        #expect(made.allSatisfy { !$0.microphoneOpen })
        atRest(session, engines: made)
    }

    /// Hang up while the chosen engine's `start` is still waiting (permission / mic / page load).
    /// Proved on `main` with `stickyEnd: true` (GPT-Live's `end` no-op'd when already ended):
    /// `Expectation failed: !engine.microphoneOpen`. The standing fake always silences on `end`,
    /// matching LiveCall after the fix; CallSession still ends again when a cancelled start returns.
    @Test func endingWhileTheEngineStartsLeavesNoMicrophone() async {
        let start = Gate()
        let engine = FakeEngine(startGate: start)
        let session = session(choice: "apple") { engine }
        let begun = Task { await session.begin() }
        await start.awaitEntered()
        #expect(session.hangUp() == nil)
        start.open()
        _ = await begun.value
        #expect(!engine.microphoneOpen)
        #expect(engine.phase != .listening)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
    }

    /// Same race through `restart`, which waits on the gateway then starts a new engine.
    @Test func endingWhileRestartWaitsOnTheGatewayStartsNoEngine() async {
        let status = Gate()
        var made: [FakeEngine] = []
        let session = session(statusGate: status) {
            let engine = FakeEngine()
            made.append(engine)
            return engine
        }
        let restarted = Task { await session.restart() }
        await status.awaitEntered()
        _ = session.hangUp()
        status.open()
        _ = await restarted.value
        #expect(made.allSatisfy { $0.starts == 0 })
        #expect(made.allSatisfy { !$0.microphoneOpen })
        atRest(session, engines: made)
    }

    /// Hang up mid-start, then begin again: the second call must start once.
    @Test func aSecondBeginAfterHangUpMidWaitStillStarts() async {
        let firstStart = Gate()
        let first = FakeEngine(startGate: firstStart)
        var engines = [first]
        let session = session(choice: "apple") {
            let next = engines[engines.count - 1]
            return next
        }
        let begun = Task { await session.begin() }
        await firstStart.awaitEntered()
        _ = session.hangUp()
        firstStart.open()
        _ = await begun.value
        #expect(!first.microphoneOpen)

        let second = FakeEngine()
        engines.append(second)
        // A new call after hang-up: the session must accept begin again.
        await session.begin()
        #expect(second.starts == 1)
        #expect(second.microphoneOpen || second.phase == .listening)
        #expect(session.call === second)
    }
}
