import Foundation
import Observation
import Testing

@testable import HermesKit
@testable import UsualUI

/// Hanging up while a call is still connecting: each wait in `CallSession.begin` / `restart`,
/// and the engine `start` they call. A slow fake gateway and a holdable fake engine, as
/// `CallTrayTests.FakeCall` and `CallTrayEndingTests.Gate`, so nothing reaches a microphone.
@MainActor
@Suite(.timeLimit(.minutes(6)))
struct CallSessionHangUpTests {
    /// A call that never reaches a microphone. `start` can wait, then opens only if hang-up
    /// hasn't already ended it, as on-device, Gateway, and GPT-Live now do after a wait.
    @MainActor @Observable final class FakeCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var starts = 0
        private(set) var microphoneOpen = false
        var startGate: Gate?

        init(phase: VoiceCall.Phase = .starting, chat: String = "forge") {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
        }

        func start() async {
            starts += 1
            if let startGate { await startGate.wait() }
            guard phase == .starting else { return }
            microphoneOpen = true
            phase = .listening
        }

        func end() {
            guard phase != .ended else { return }
            phase = .ended
            microphoneOpen = false
        }
    }

    /// The gateway answering slowly, as Hermes's status route can.
    @MainActor final class Gate {
        private var waiting: CheckedContinuation<Void, Never>?
        var isWaiting = false
        func wait() async {
            await withCheckedContinuation { continuation in
                waiting = continuation
                isWaiting = true
            }
        }
        func open() {
            waiting?.resume()
            waiting = nil
            isWaiting = false
        }
    }

    private func liveCall() -> LiveCall {
        LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
    }

    private func pickingSession(engine: any CallEngine, status: (() async -> VoiceLiveStatus?)? = nil)
        -> CallSession
    {
        let session = CallSession(thread: engine.thread, profile: "forge")
        session.hooks.choice = { "gpt-live" }
        session.hooks.liveStatus =
            status ?? {
                VoiceLiveStatus(mode: "gpt-live", available: true)
            }
        session.hooks.engine = { _ in engine }
        return session
    }

    private func atRest(_ session: CallSession, engine: FakeCall) {
        #expect(engine.starts == 0 || !engine.microphoneOpen)
        #expect(!engine.microphoneOpen)
        #expect(session.call.phase == .ended)
        #expect(session.isOver)
    }

    // MARK: - Gateway status (`await ask()`)

    /// Already covered on the Mac in `CallTrayEndingTests`; here it runs on both platforms.
    @Test func hangingUpWhileTheGatewayAnswersStartsNothing() async throws {
        let gate = Gate()
        let made = FakeCall()
        let session = pickingSession(engine: made) {
            await gate.wait()
            return VoiceLiveStatus(mode: "gpt-live", available: true)
        }
        let begun = Task { await session.begin() }
        try await poll("the gateway to wait") { gate.isWaiting }
        #expect(session.hangUp() == nil)
        gate.open()
        _ = await begun.value
        #expect(made.starts == 0)
        atRest(session, engine: made)
        #expect(!(session.call === made))
    }

    @Test func hangingUpWhileRestartWaitsOnTheGatewayStartsNothing() async throws {
        let gate = Gate()
        let made = FakeCall()
        let session = pickingSession(engine: made) {
            await gate.wait()
            return VoiceLiveStatus(mode: "gpt-live", available: true)
        }
        let restarted = Task { await session.restart() }
        try await poll("the gateway to wait") { gate.isWaiting }
        _ = session.hangUp()
        gate.open()
        _ = await restarted.value
        #expect(made.starts == 0)
        atRest(session, engine: made)
    }

    // MARK: - Engine `start` (on-device / Gateway: they re-check after a wait)

    @Test func hangingUpWhileACheckingEngineStartsOpensNoMicrophone() async throws {
        let gate = Gate()
        let made = FakeCall()
        made.startGate = gate
        let session = pickingSession(engine: made)
        let begun = Task { await session.begin() }
        try await poll("the engine to wait") { gate.isWaiting }
        _ = session.hangUp()
        gate.open()
        _ = await begun.value
        #expect(!made.microphoneOpen)
        #expect(session.call.phase == .ended)
        #expect(session.isOver)
    }

    @Test func hangingUpWhileRestartStartsACheckingEngineOpensNoMicrophone() async throws {
        let gate = Gate()
        let made = FakeCall()
        made.startGate = gate
        let session = pickingSession(engine: made)
        let restarted = Task { await session.restart() }
        try await poll("the engine to wait") { gate.isWaiting }
        _ = session.hangUp()
        gate.open()
        _ = await restarted.value
        #expect(!made.microphoneOpen)
        #expect(session.call.phase == .ended)
        #expect(session.isOver)
    }

    // MARK: - Engine `start` (GPT-Live: permission, then the page that takes the microphone)

    @Test func hangingUpWhileLiveCallAsksForTheMicrophoneOpensNone() async throws {
        let gate = Gate()
        let live = liveCall()
        live.testPermission = {
            await gate.wait()
            return true
        }
        let session = pickingSession(engine: live)
        let begun = Task { await session.begin() }
        try await poll("permission to wait") { gate.isWaiting }
        _ = session.hangUp()
        gate.open()
        _ = await begun.value
        #expect(!live.openedMicrophone)
        #expect(live.phase == .ended)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
    }

    @Test func hangingUpWhileRestartAsksLiveCallForTheMicrophoneOpensNone() async throws {
        let gate = Gate()
        let live = liveCall()
        live.testPermission = {
            await gate.wait()
            return true
        }
        let session = pickingSession(engine: live)
        let restarted = Task { await session.restart() }
        try await poll("permission to wait") { gate.isWaiting }
        _ = session.hangUp()
        gate.open()
        _ = await restarted.value
        #expect(!live.openedMicrophone)
        #expect(live.phase == .ended)
        #expect(session.isOver)
    }

    /// A new call right after End, while the first one's wait is still finishing: only the
    /// second starts, once.
    @Test func aSecondCallAfterHangUpMidWaitStartsOnce() async throws {
        let firstGate = Gate()
        let first = liveCall()
        first.testPermission = {
            await firstGate.wait()
            return true
        }
        let firstSession = pickingSession(engine: first)
        let begun = Task { await firstSession.begin() }
        try await poll("the first permission to wait") { firstGate.isWaiting }
        _ = firstSession.hangUp()

        let second = liveCall()
        second.testPermission = { true }
        let secondSession = pickingSession(engine: second)
        _ = await secondSession.begin()
        firstGate.open()
        _ = await begun.value

        #expect(!first.openedMicrophone)
        #expect(first.phase == .ended)
        #expect(second.openedMicrophone)
        #expect(second.phase == .starting)
    }
}
