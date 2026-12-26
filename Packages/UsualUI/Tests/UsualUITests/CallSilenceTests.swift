import Foundation
import HermesKit
import Observation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A live call with nobody speaking ends itself after 5 minutes. The clock is injected, so the
/// test does not wait. Fakes only; no real gateway or microphone.
@MainActor @Suite(.timeLimit(.minutes(6)))
struct CallSilenceTests {
    /// A call that never reaches a microphone. `start` can wait, as a real engine does.
    @MainActor @Observable final class FakeCall: CallEngine {
        let thread: ChatThread
        var phase: VoiceCall.Phase
        var transcript: [VoiceCall.Line] = []
        var heard = ""
        var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var microphoneOpen = false
        var onEnd: (() -> Void)?

        init(phase: VoiceCall.Phase = .listening, chat: String = "forge") {
            thread = ChatThread(contactID: chat) { nil }
            self.phase = phase
        }

        func start() async {
            microphoneOpen = true
            if phase == .starting { phase = .listening }
        }

        func end() {
            microphoneOpen = false
            phase = .ended
            onEnd?()
        }
    }

    private let silence = CallSession.silenceLimit
    private let sentence = CallSession.endedForSilence

    private func notices(_ thread: ChatThread) -> [String] {
        thread.state.items.compactMap { item in
            if case .notice(let text) = item.content { return text }
            return nil
        }
    }

    /// A live call, its hold taken, the clock at `now`.
    private func liveCall(
        _ engine: FakeCall, now: @escaping () -> Date, holds: @escaping (Int) -> Void
    ) -> CallSession {
        let session = CallSession(engine: engine)
        session.hooks.now = now
        let hold = CallLinkHold(
            begin: { holds(1) },
            end: { holds(-1) })
        session.holdLink(hold)
        session.phaseChanged(engine.phase)
        session.checkIdle()
        return session
    }

    @Test func fiveMinutesOfSilenceEndsTheCall() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let engine = FakeCall(phase: .listening)
        engine.onEnd = { CallAudioSession.deactivate() }
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let session = liveCall(engine, now: { now }, holds: { holds += $0 })
        #expect(holds == 1)
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver, "the call stayed up after 5 minutes of silence")
        #expect(engine.phase == .ended)
        #expect(!engine.microphoneOpen)
        #expect(holds == 0, "the hold stayed taken after the call ended for silence")
        #expect(deactivated == 1)
        #expect(notices(engine.thread).contains(sentence), "the chat has no sentence for the silence")
        #expect(sentence == "The call ended after 5 minutes of silence.")
    }

    @Test func wordsAtFourFiftyNineRestartTheCount() {
        let engine = FakeCall(phase: .listening)
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let session = liveCall(engine, now: { now }, holds: { holds += $0 })
        now = now.addingTimeInterval(silence - 1)
        engine.heard = "hello"
        session.checkIdle()
        now = now.addingTimeInterval(1)
        session.checkIdle()
        #expect(!session.isOver, "words at 4:59 did not restart the silence count")
        #expect(engine.phase == .listening)
        engine.heard = ""
        session.checkIdle()
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver)
        #expect(holds == 0)
        #expect(notices(engine.thread).contains(sentence))
    }

    @Test func aLongReplyDoesNotEndTheCallUntilFiveQuietMinutesAfter() {
        let engine = FakeCall(phase: .listening)
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let session = liveCall(engine, now: { now }, holds: { holds += $0 })
        engine.phase = .thinking
        engine.thread.state.sendLocally("Find what's filling the disk")
        session.phaseChanged(.thinking)
        now = now.addingTimeInterval(7 * 60)
        session.checkIdle()
        #expect(!session.isOver, "a 7-minute reply ended the call")
        #expect(engine.phase == .thinking)
        #expect(holds == 1)
        engine.thread.state.endTurnLocally()
        engine.phase = .listening
        session.phaseChanged(.listening)
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver, "5 quiet minutes after the reply did not end the call")
        #expect(holds == 0)
        #expect(notices(engine.thread).contains(sentence))
    }

    @Test func fiveMinutesOfSilenceEndsTheCallInTheBackground() {
        CallAway.awayForTesting = true
        defer { CallAway.awayForTesting = nil }
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let engine = FakeCall(phase: .listening)
        engine.onEnd = { CallAudioSession.deactivate() }
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let session = liveCall(engine, now: { now }, holds: { holds += $0 })
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver, "the call stayed up after 5 minutes of silence in the background")
        #expect(holds == 0)
        #expect(deactivated == 1)
        #expect(notices(engine.thread).contains(sentence))
    }

    /// GPT-Live: the page's `started`, `transcript` and `level` events, not a fake engine.
    private func liveSession(now: @escaping () -> Date, holds: @escaping (Int) -> Void) -> (CallSession, LiveCall) {
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        call.received(["type": "started"])
        let session = CallSession(engine: call)
        session.hooks.now = now
        let hold = CallLinkHold(
            begin: { holds(1) },
            end: { holds(-1) })
        session.holdLink(hold)
        session.phaseChanged(call.phase)
        session.checkIdle()
        return (session, call)
    }

    @Test func fiveMinutesOfSilenceEndsAGptLiveCall() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let (session, call) = liveSession(now: { now }, holds: { holds += $0 })
        #expect(call.phase == .listening)
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver, "the GPT-Live call stayed up after 5 minutes of silence")
        #expect(call.phase == .ended)
        #expect(holds == 0)
        #expect(deactivated == 1)
        #expect(notices(call.thread).contains(sentence))
    }

    @Test func gptLiveWordsAtFourFiftyNineRestartTheCount() {
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let (session, call) = liveSession(now: { now }, holds: { holds += $0 })
        now = now.addingTimeInterval(silence - 1)
        call.received(["type": "transcript", "speaker": "user", "text": "hello"])
        session.checkIdle()
        now = now.addingTimeInterval(1)
        session.checkIdle()
        #expect(!session.isOver, "GPT-Live words at 4:59 did not restart the silence count")
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver)
        #expect(holds == 0)
        call.end()
    }

    @Test func aLongGptLiveReplyDoesNotEndTheCallUntilFiveQuietMinutesAfter() {
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var holds = 0
        let (session, call) = liveSession(now: { now }, holds: { holds += $0 })
        call.received(["type": "level", "mic": 0.0, "speaking": true])
        session.phaseChanged(call.phase)
        #expect(call.phase == .speaking)
        now = now.addingTimeInterval(7 * 60)
        session.checkIdle()
        #expect(!session.isOver, "a 7-minute GPT-Live reply ended the call")
        call.received(["type": "level", "mic": 0.0, "speaking": false])
        session.phaseChanged(call.phase)
        #expect(call.phase == .listening)
        now = now.addingTimeInterval(silence)
        session.checkIdle()
        #expect(session.isOver, "5 quiet minutes after the GPT-Live reply did not end the call")
        #expect(holds == 0)
        #expect(notices(call.thread).contains(sentence))
    }
}
