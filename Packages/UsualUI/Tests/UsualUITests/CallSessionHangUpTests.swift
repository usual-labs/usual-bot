import Foundation
import HermesKit
import Observation
import Testing
import WebKit

@testable import HermesKit
@testable import UsualUI

/// Hang up while a call is still connecting: every wait in `begin` and `restart` must leave no
/// engine started and the microphone shut, and a later call must still start.
@MainActor @Suite(.timeLimit(.minutes(6)))
struct CallSessionHangUpTests {
    /// A call that never reaches a microphone. `start` can wait, as a real engine's permission
    /// and audio can.
    @MainActor @Observable final class FakeCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false

        private(set) var starts = 0
        /// The microphone, as a start that doesn't re-check hang-up would leave it.
        private(set) var microphoneOpen = false
        var startGate: Gate?

        init(phase: VoiceCall.Phase = .starting, chat: String = "forge") {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
        }

        func start() async {
            starts += 1
            if let startGate { await startGate.wait() }
            // A late start, as GPT-Live's permission wait was: hang-up must still leave the
            // microphone shut, whether `start` itself stops or `end` runs again afterwards.
            microphoneOpen = true
            if phase == .starting { phase = .listening }
        }

        func end() {
            // Always shut: hang-up ends the engine, a late start may open the microphone, and
            // `startCall` ends the engine again. A second end must still shut it.
            microphoneOpen = false
            phase = .ended
        }
    }

    /// Holds an async wait until the test lets it go.
    @MainActor final class Gate {
        private var waiting: CheckedContinuation<Void, Never>?
        var isWaiting: Bool { waiting != nil }
        func wait() async { await withCheckedContinuation { waiting = $0 } }
        func open() {
            waiting?.resume()
            waiting = nil
        }
    }

    private func session(choice: String, live: Gate?, engine: FakeCall) -> CallSession {
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { choice }
        if let live {
            session.hooks.liveStatus = {
                await live.wait()
                return VoiceLiveStatus(mode: "gpt-live", available: true)
            }
        }
        session.hooks.engine = { (_: CallSettings.Engine) in engine }
        return session
    }

    private func atRest(_ session: CallSession, engine: FakeCall, started: Int) {
        #expect(engine.starts == started)
        #expect(!engine.microphoneOpen)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
        if started > 0 { #expect(engine.phase == .ended) }
    }

    /// Automatic choice (`""`) also waits on the gateway.
    @Test func hangingUpWhileAutomaticChoiceAsksTheGatewayStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "", live: live, engine: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway to be asked for automatic choice") { live.isWaiting }
        #expect(session.hangUp() == nil)
        live.open()
        _ = await begun.value
        atRest(session, engine: made, started: 0)
        #expect(!(session.call === made))
    }

    /// `hooks.liveStatus` (`await ask()`): hang up while the gateway answers.
    @Test func hangingUpWhileTheGatewayAnswersStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "gpt-live", live: live, engine: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway to be asked") { live.isWaiting }
        #expect(session.hangUp() == nil)
        live.open()
        _ = await begun.value
        atRest(session, engine: made, started: 0)
        #expect(!(session.call === made))
    }

    /// Same wait on `restart`.
    @Test func hangingUpWhileRestartAsksTheGatewayStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "gpt-live", live: live, engine: made)
        let restarted = Task { await session.restart() }
        try await poll("the gateway to be asked on restart") { live.isWaiting }
        _ = session.hangUp()
        live.open()
        _ = await restarted.value
        atRest(session, engine: made, started: 0)
    }

    /// `await startCall` / `await engine.start()`: hang up while the engine is coming up.
    @Test func hangingUpWhileTheEngineStartsLeavesTheMicrophoneShut() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: "apple", live: nil, engine: made)
        let begun = Task { await session.begin() }
        try await poll("the engine to be starting") { start.isWaiting }
        #expect(made.starts == 1)
        _ = session.hangUp()
        start.open()
        _ = await begun.value
        atRest(session, engine: made, started: 1)
    }

    /// Same engine wait on `restart`. The first `begin` is skipped: restart replaces the engine
    /// and starts the new one.
    @Test func hangingUpWhileRestartStartsTheEngineLeavesTheMicrophoneShut() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: "apple", live: nil, engine: made)
        let restarted = Task { await session.restart() }
        try await poll("the restarted engine to be starting") { start.isWaiting }
        _ = session.hangUp()
        start.open()
        _ = await restarted.value
        atRest(session, engine: made, started: 1)
    }

    /// A handed-in engine (`picksEngine` false) still goes through `startCall`.
    @Test func hangingUpWhileAHandedInEngineStartsLeavesTheMicrophoneShut() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = CallSession(engine: made)
        let begun = Task { await session.begin() }
        try await poll("the handed-in engine to be starting") { start.isWaiting }
        _ = session.hangUp()
        start.open()
        _ = await begun.value
        atRest(session, engine: made, started: 1)
    }

    /// Gateway choice skips the live-status wait and goes to `startCall`.
    @Test func hangingUpWhileAGatewayEngineStartsLeavesTheMicrophoneShut() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: CallSettings.gateway, live: nil, engine: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway engine to be starting") { start.isWaiting }
        _ = session.hangUp()
        start.open()
        _ = await begun.value
        atRest(session, engine: made, started: 1)
    }

    /// GPT-Live: hang up after the gateway answered, while the new engine starts.
    @Test func hangingUpWhileTheLiveEngineStartsLeavesTheMicrophoneShut() async throws {
        let live = Gate()
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: "gpt-live", live: live, engine: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway to be asked") { live.isWaiting }
        live.open()
        try await poll("the live engine to be starting") { start.isWaiting }
        _ = session.hangUp()
        start.open()
        _ = await begun.value
        atRest(session, engine: made, started: 1)
        #expect(session.call === made)
    }

    /// GPT-Live's own permission wait: hang up while the prompt is up, and load nothing.
    @Test func endingWhileLiveCallAsksForTheMicrophoneLoadsNothing() async throws {
        let start = Gate()
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        var asked = false
        call.permissionForTesting = {
            asked = true
            await start.wait()
            return true
        }
        let session = CallSession(engine: call)
        let begun = Task { await session.begin() }
        try await poll("the microphone prompt") { asked }
        #expect(session.hangUp() == nil)
        start.open()
        _ = await begun.value
        #expect(session.isOver)
        #expect(call.phase == .ended)
        #expect(!call.webView.isLoading)
        #expect(call.webView.url == nil)
    }

    /// Hang up mid-wait, then a second call: it starts once.
    @Test func aSecondCallAfterHangingUpMidWaitStartsOnce() async throws {
        let live = Gate()
        let firstEngine = FakeCall()
        let first = session(choice: "gpt-live", live: live, engine: firstEngine)
        let begun = Task { await first.begin() }
        try await poll("the first call's gateway wait") { live.isWaiting }
        _ = first.hangUp()
        live.open()
        _ = await begun.value
        atRest(first, engine: firstEngine, started: 0)

        let secondEngine = FakeCall()
        let second = session(choice: "apple", live: nil, engine: secondEngine)
        _ = await second.begin()
        #expect(secondEngine.starts == 1)
        #expect(secondEngine.microphoneOpen)
        #expect(secondEngine.phase == .listening)
        #expect(!second.isOver)
        _ = second.hangUp()
        #expect(!secondEngine.microphoneOpen)
        #expect(secondEngine.phase == .ended)
    }
}
