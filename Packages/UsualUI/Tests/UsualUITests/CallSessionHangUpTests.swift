import Foundation
import HermesKit
import Observation
import Testing
import WebKit

@testable import HermesKit
@testable import UsualUI

/// Hang up while a call is still connecting: nothing starts afterwards, the microphone stays
/// shut, and a later call still comes up once. Fakes only; no real gateway or microphone.
@MainActor @Suite(.timeLimit(.minutes(6)))
struct CallSessionHangUpTests {
    /// The gateway answering slowly, as Hermes's status route can.
    @MainActor final class Gate {
        private var waiting: CheckedContinuation<Void, Never>?
        var isWaiting: Bool { waiting != nil }
        func wait() async { await withCheckedContinuation { waiting = $0 } }
        func open() {
            waiting?.resume()
            waiting = nil
        }
    }

    /// A call that never reaches a microphone. `start` can wait, as a real engine does.
    @MainActor @Observable final class FakeCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var starts = 0
        /// The microphone, which start opens and end shuts.
        private(set) var microphoneOpen = false
        var startGate: Gate?
        var enteredStart = false
        var onEnd: (() -> Void)?

        init(phase: VoiceCall.Phase = .starting, chat: String = "forge") {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
        }

        func start() async {
            enteredStart = true
            if let startGate { await startGate.wait() }
            starts += 1
            microphoneOpen = true
            if phase == .starting { phase = .listening }
        }

        func end() {
            microphoneOpen = false
            phase = .ended
            onEnd?()
        }
    }

    private func session(choice: String, live: Gate? = nil, made: FakeCall) -> CallSession {
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { choice }
        if let live {
            session.hooks.liveStatus = {
                await live.wait()
                return VoiceLiveStatus(mode: "gpt-live", available: true)
            }
        }
        session.hooks.engine = { _ in made }
        return session
    }

    private func atRest(_ session: CallSession, _ engine: FakeCall) {
        #expect(engine.starts == 0)
        #expect(!engine.microphoneOpen)
        #expect(engine.phase == .ended || session.call.phase == .ended)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
    }

    // MARK: - begin()

    @Test func endingWhileBeginAsksTheGatewayStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "gpt-live", live: live, made: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway wait") { live.isWaiting }
        #expect(session.hangUp() == nil)
        live.open()
        _ = await begun.value
        atRest(session, made)
        #expect(!(session.call === made))
    }

    @Test func endingWhileBeginStartsTheEngineStartsNothing() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: "apple", made: made)
        let begun = Task { await session.begin() }
        try await poll("the engine start") { made.enteredStart }
        #expect(session.hangUp() == nil)
        start.open()
        _ = await begun.value
        #expect(!made.microphoneOpen)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
        #expect(made.phase == .ended)
    }

    @Test func endingWhileAHandedInEngineStartsStartsNothing() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = CallSession(engine: made)
        let begun = Task { await session.begin() }
        try await poll("the engine start") { made.enteredStart }
        #expect(session.hangUp() == nil)
        start.open()
        _ = await begun.value
        #expect(!made.microphoneOpen)
        #expect(session.isOver)
        #expect(made.phase == .ended)
    }

    @Test func endingWhileBeginAsksGatewayEngineStartsNothing() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: CallSettings.gateway, made: made)
        let begun = Task { await session.begin() }
        try await poll("the engine start") { made.enteredStart }
        #expect(session.hangUp() == nil)
        start.open()
        _ = await begun.value
        #expect(!made.microphoneOpen)
        #expect(session.isOver)
        #expect(made.phase == .ended)
    }

    @Test func endingWhileAutomaticChoiceAsksTheGatewayStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "", live: live, made: made)
        let begun = Task { await session.begin() }
        try await poll("the gateway wait") { live.isWaiting }
        #expect(session.hangUp() == nil)
        live.open()
        _ = await begun.value
        atRest(session, made)
    }

    // MARK: - restart()

    @Test func endingWhileRestartAsksTheGatewayStartsNothing() async throws {
        let live = Gate()
        let made = FakeCall()
        let session = session(choice: "gpt-live", live: live, made: made)
        let restarted = Task { await session.restart() }
        try await poll("the gateway wait") { live.isWaiting }
        _ = session.hangUp()
        live.open()
        _ = await restarted.value
        #expect(made.starts == 0)
        #expect(!made.microphoneOpen)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
    }

    @Test func endingWhileRestartStartsTheEngineStartsNothing() async throws {
        let start = Gate()
        let made = FakeCall()
        made.startGate = start
        let session = session(choice: "apple", made: made)
        let restarted = Task { await session.restart() }
        try await poll("the engine start") { made.enteredStart }
        _ = session.hangUp()
        start.open()
        _ = await restarted.value
        #expect(!made.microphoneOpen)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
        #expect(made.phase == .ended)
    }

    // MARK: - LiveCall.start() (the permission wait)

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

    // MARK: - a second call

    @Test func aSecondCallAfterHangingUpMidWaitStartsOnce() async throws {
        let live = Gate()
        let first = FakeCall()
        let session = session(choice: "gpt-live", live: live, made: first)
        let begun = Task { await session.begin() }
        try await poll("the gateway wait") { live.isWaiting }
        #expect(session.hangUp() == nil)
        live.open()
        _ = await begun.value
        #expect(first.starts == 0)

        let secondEngine = FakeCall()
        let second = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        second.hooks.choice = { "apple" }
        second.hooks.engine = { _ in secondEngine }
        #expect(await second.begin())
        #expect(secondEngine.starts == 1)
        #expect(secondEngine.microphoneOpen)
        #expect(secondEngine.phase == .listening)
        _ = second.hangUp()
        #expect(!secondEngine.microphoneOpen)
    }

    @Test func theLinkHoldCountsTheCallAndLetsGoWhenItEnds() {
        let engine = FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        session.holdLink(hold)
        #expect(holds == 1)
        session.finish()
        session.releaseLink(hold)
        session.releaseLink(hold)
        #expect(holds == 0)
        #expect(!engine.microphoneOpen)
    }

    @Test func aFailedStartStillLetsTheLinkHoldGo() async {
        let engine = FakeCall(phase: .starting)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        #expect(holds == 1)
        engine.phase = .failed("The microphone couldn't start.")
        session.phaseChanged(.failed("The microphone couldn't start."))
        #expect(holds == 0, "the hold stayed taken after the call failed to start")
        session.finish()
        session.releaseLink(hold)
        #expect(holds == 0)
    }

    @Test func aFailureMidCallLetsTheLinkHoldGo() {
        let engine = FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        session.phaseChanged(.listening)
        #expect(holds == 1)
        engine.phase = .failed("The microphone stopped.")
        session.phaseChanged(.failed("The microphone stopped."))
        #expect(holds == 0, "the hold stayed taken after the call failed")
    }

    @Test func aFailureDropsTheHoldWithoutTheTray() async throws {
        let engine = FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        #expect(holds == 1)
        engine.phase = .failed("The microphone stopped.")
        try await poll("the hold to drop without the tray") { holds == 0 }
    }

    @Test func aRetryThatBecomesLiveTakesTheHoldAgain() async throws {
        let engine = FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        engine.phase = .failed("The microphone stopped.")
        try await poll("the hold to drop") { holds == 0 }
        engine.phase = .listening
        try await poll("the hold to return") { holds == 1 }
        session.finish()
    }

    @Test func endingTheCallLetsTheLinkHoldGo() {
        let engine = FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        let hold = CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 })
        session.holdLink(hold)
        session.phaseChanged(.listening)
        session.finish()
        #expect(holds == 0, "the hold stayed taken after the call ended")
    }

    @Test func endingACallDeactivatesTheAudioSession() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let engine = FakeCall(phase: .listening)
        engine.onEnd = { CallAudioSession.deactivate() }
        let session = CallSession(engine: engine)
        session.finish()
        #expect(deactivated == 1)
        #expect(!engine.microphoneOpen)
    }

    @Test func endingALiveCallDeactivatesTheAudioSession() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        call.end()
        #expect(deactivated == 1)
    }
}
