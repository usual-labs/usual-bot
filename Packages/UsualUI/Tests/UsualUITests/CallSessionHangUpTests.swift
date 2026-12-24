import Foundation
import HermesKit
import Observation
import Testing

@testable import HermesKit
@testable import UsualUI

/// Hanging up while `CallSession` is still waiting on the gateway or an engine must leave no
/// engine running and the session at rest.
@MainActor struct CallSessionHangUpTests {
    /// A call that never reaches a microphone; `start()` can wait like a slow gateway or engine.
    @MainActor @Observable final class SlowCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var starts = 0
        let startGate: Gate?

        init(phase: VoiceCall.Phase = .starting, chat: String = "forge", startGate: Gate? = nil) {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
            self.startGate = startGate
        }

        /// Models an engine that can reach `.listening` after a hung-up connect unless the
        /// session tears it down when the wait returns.
        func start() async {
            if let startGate { await startGate.wait() }
            starts += 1
            phase = .listening
        }

        func end() { phase = .ended }
    }

    /// The gateway or an engine held until `open()`.
    @MainActor final class Gate {
        private var waiting: CheckedContinuation<Void, Never>?
        var isWaiting: Bool { waiting != nil }
        func wait() async { await withCheckedContinuation { waiting = $0 } }
        func open() {
            waiting?.resume()
            waiting = nil
        }
    }

    private func slowGPTLiveSession(statusGate: Gate, made: SlowCall) -> CallSession {
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { "gpt-live" }
        session.hooks.liveStatus = {
            await statusGate.wait()
            return VoiceLiveStatus(mode: "gpt-live", available: true)
        }
        session.hooks.engine = { (_: CallSettings.Engine) in made }
        return session
    }

    @Test func endingWhileTheGatewayAnswersStartsNothing() async {
        let statusGate = Gate()
        let made = SlowCall()
        let session = slowGPTLiveSession(statusGate: statusGate, made: made)
        let begun = Task { await session.begin() }
        while !statusGate.isWaiting { await Task.yield() }
        #expect(session.hangUp() == nil)
        statusGate.open()
        _ = await begun.value
        #expect(made.starts == 0)
        #expect(session.isOver)
        #expect(session.call.phase == .ended)
    }

    @Test func endingWhileTheEngineStartsStartsNothing() async {
        let gate = Gate()
        let made = SlowCall(startGate: gate)
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { "apple" }
        session.hooks.engine = { (_: CallSettings.Engine) in made }
        let begun = Task { await session.begin() }
        while !gate.isWaiting { await Task.yield() }
        _ = session.hangUp()
        gate.open()
        _ = await begun.value
        #expect(made.phase == .ended)
        #expect(session.isOver)
    }

    @Test func endingWhileAPrebuiltEngineStartsStartsNothing() async {
        let gate = Gate()
        let made = SlowCall(startGate: gate)
        let session = CallSession(engine: made)
        let begun = Task { await session.begin() }
        while !gate.isWaiting { await Task.yield() }
        _ = session.hangUp()
        gate.open()
        _ = await begun.value
        #expect(made.phase == .ended)
    }

    @Test func endingWhileUseOnDeviceStartsStartsNothing() async {
        let gate = Gate()
        let gateway = SlowCall(phase: .listening)
        let onDevice = SlowCall(startGate: gate)
        let session = CallSession(engine: gateway)
        session.hooks.onDevice = { _ in onDevice }
        let switching = Task { await session.useOnDevice() }
        while !gate.isWaiting { await Task.yield() }
        _ = session.hangUp()
        gate.open()
        _ = await switching.value
        #expect(onDevice.phase == .ended)
    }

    @Test func endingWhileRestartWaitsStartsNothing() async {
        let statusGate = Gate()
        let made = SlowCall()
        let session = slowGPTLiveSession(statusGate: statusGate, made: made)
        let restarted = Task { await session.restart() }
        while !statusGate.isWaiting { await Task.yield() }
        _ = session.hangUp()
        statusGate.open()
        _ = await restarted.value
        #expect(made.starts == 0)
        #expect(made.phase == .starting)
        #expect(session.call.phase == .ended)
    }

    @Test func cancellingWhileTheEngineStartsStartsNothing() async {
        let gate = Gate()
        let made = SlowCall(startGate: gate)
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { "apple" }
        session.hooks.engine = { (_: CallSettings.Engine) in made }
        let begun = Task { await session.begin() }
        while !gate.isWaiting { await Task.yield() }
        begun.cancel()
        gate.open()
        _ = await begun.result
        #expect(made.phase == .ended)
    }

    /// A new tray makes a new session; the old one stayed ended after a hang-up mid-connect.
    @Test func aFreshSessionStartsOnceAfterAnotherHungUp() async {
        let ended = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        ended.hooks.choice = { "apple" }
        _ = ended.hangUp()

        let next = SlowCall()
        let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
        session.hooks.choice = { "apple" }
        session.hooks.engine = { (_: CallSettings.Engine) in next }
        await session.begin()
        #expect(next.starts == 1)
        #expect(next.phase == .listening)
        _ = session.hangUp()
    }
}
