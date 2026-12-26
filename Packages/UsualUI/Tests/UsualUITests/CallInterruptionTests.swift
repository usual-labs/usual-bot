import AVFoundation
import Foundation
import HermesKit
import Testing

@testable import HermesKit
@testable import UsualUI

/// An interruption whose ended notice never comes. The clock is injected: no real wait.
@MainActor @Suite(.timeLimit(.minutes(6))) struct CallInterruptionTests {
    @Test func aSecondProbeThatActivatesListensAgain() {
        var time: TimeInterval = 0
        var probes = 0
        let audio = CallAudio(testing: MuteSwitch())
        audio.interruptionNow = { time }
        audio.activateForTesting = {
            probes += 1
            return probes >= 2
        }
        audio.interruptForTesting(at: 0)
        #expect(audio.keepListening())
        #expect(audio.interruptedForTesting)
        time = 5
        #expect(audio.keepListening())
        #expect(audio.interruptedForTesting, "the first probe should still be refused")
        time = 10
        #expect(audio.keepListening())
        #expect(!audio.interruptedForTesting, "the call did not listen again after the session activated")
        #expect(probes == 2)
    }

    @Test func anInterruptionThatNeverActivatesEndsTheCall() async throws {
        var time: TimeInterval = 0
        let audio = CallAudio(testing: MuteSwitch())
        audio.interruptionNow = { time }
        audio.activateForTesting = { false }
        audio.interruptForTesting(at: 0)

        let engine = CallSessionHangUpTests.FakeCall(phase: .listening)
        let session = CallSession(engine: engine)
        var holds = 0
        session.holdLink(CallLinkHold(begin: { holds += 1 }, end: { holds -= 1 }))
        #expect(holds == 1)

        time = CallInterruption.giveUpAfter
        #expect(!audio.keepListening())
        // The call loop ends the engine the same way when `keepListening` gives up.
        engine.phase = .failed(CallAway.microphoneStopped())
        try await poll("the hold to drop") { holds == 0 }
        #expect(engine.phase == .failed(CallAway.microphoneStopped()))
        session.finish()
        #expect(!engine.microphoneOpen)
        #expect(holds == 0)
    }
}
