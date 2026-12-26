import Foundation
import HermesKit
import Testing

@testable import HermesKit
@testable import UsualUI

/// GPT-Live: a page that stops posting, or whose web process dies, ends the call. The clock is
/// injected, so the test does not wait 15 seconds.
@MainActor struct LiveCallWatchTests {
    @Test func aSilentPageEndsTheCall() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        var now = Date(timeIntervalSinceReferenceDate: 0)
        call.now = { now }
        call.heardPage()
        now = now.addingTimeInterval(LiveCall.pageSilence - 1)
        call.checkPage()
        #expect(call.phase == .starting, "the call ended before the page had been silent long enough")
        now = now.addingTimeInterval(1)
        call.checkPage()
        #expect(call.phase == .failed(CallAway.endedWhileLocked))
        #expect(deactivated == 1)
        call.end()
    }

    @Test func aDeadWebProcessEndsTheCall() {
        var deactivated = 0
        CallAudioSession.deactivateForTesting = { deactivated += 1 }
        defer { CallAudioSession.deactivateForTesting = nil }
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        call.pageDied()
        #expect(call.phase == .failed(CallAway.endedWhileLocked))
        #expect(deactivated == 1)
    }
}
