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
        #expect(call.phase == .failed(CallAway.stoppedResponding))
        #expect(deactivated == 1)
        call.end()
    }

    @Test func aSilentPageInTheForegroundDoesNotSayThePhoneWasLocked() {
        CallAway.awayForTesting = false
        defer { CallAway.awayForTesting = nil }
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        var now = Date(timeIntervalSinceReferenceDate: 0)
        call.now = { now }
        call.heardPage()
        now = now.addingTimeInterval(LiveCall.pageSilence)
        call.checkPage()
        #expect(call.phase == .failed(CallAway.stoppedResponding))
        call.end()
    }

    @Test func aSilentPageWhileLockedKeepsTheLockedSentence() {
        CallAway.awayForTesting = true
        defer { CallAway.awayForTesting = nil }
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        var now = Date(timeIntervalSinceReferenceDate: 0)
        call.now = { now }
        call.heardPage()
        now = now.addingTimeInterval(LiveCall.pageSilence)
        call.checkPage()
        #expect(call.phase == .failed(CallAway.endedWhileLocked))
        call.end()
    }

    @Test func theWatchdogDoesNotStartBeforeTheFirstHeartbeat() {
        let call = LiveCall(
            thread: ChatThread(contactID: "forge") { nil }, profile: "forge",
            service: VoiceLiveService(auth: { nil }))
        var now = Date(timeIntervalSinceReferenceDate: 0)
        call.now = { now }
        now = now.addingTimeInterval(LiveCall.pageSilence + 1)
        call.checkPage()
        #expect(call.phase == .starting, "a slow start ended the call before the page had connected")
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
        #expect(call.phase == .failed(CallAway.stoppedResponding))
        #expect(deactivated == 1)
    }
}
