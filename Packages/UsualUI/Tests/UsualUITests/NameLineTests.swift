import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct NameLineTests {
    private let since = Date(timeIntervalSince1970: 1_000_000)

    @Test func nothingAppliesSaysNothing() {
        #expect(NameLine.choose(link: nil, paused: false, workingSince: nil, advanced: false) == nil)
    }

    /// The link note, then Paused, then Working.
    @Test func theLinkNoteComesFirstThenPausedThenWorking() {
        #expect(
            NameLine.choose(link: .noNetwork, paused: true, workingSince: since, advanced: false)
                == .link(.noNetwork))
        #expect(NameLine.choose(link: nil, paused: true, workingSince: since, advanced: false) == .paused)
        #expect(
            NameLine.choose(link: nil, paused: false, workingSince: since, advanced: false)
                == .working(since: since))
    }

    /// The Advanced view keeps its bar, so the name says nothing about the work.
    @Test func theAdvancedViewSaysNothingAboutTheWork() {
        #expect(NameLine.choose(link: nil, paused: false, workingSince: since, advanced: true) == nil)
        #expect(NameLine.choose(link: nil, paused: true, workingSince: since, advanced: true) == .paused)
    }

    @Test func theMacSaysForHowLong() {
        #expect(NameLine.workingText(seconds: 4 * 60 + 10, onPhone: false) == "Working · 4 min")
        #expect(NameLine.workingText(seconds: 30, onPhone: false) == "Working")
        #expect(NameLine.workingText(seconds: 4 * 60, onPhone: false, withTime: false) == "Working")
    }

    @Test func theIPhoneSaysOnlyWorking() {
        #expect(NameLine.workingText(seconds: 4 * 60, onPhone: true) == "Working")
    }

    @Test func voiceOverHearsItInWords() {
        #expect(NameLine.workingSpoken(seconds: 4 * 60) == "Working in the background, 4 minutes")
        #expect(NameLine.workingSpoken(seconds: 10) == "Working in the background")
    }

    /// The Simple view has no bar for background commands; the Advanced view keeps it.
    @Test func theSimpleViewAddsNoProcessesBar() {
        #expect(!ComposerBar.showsProcesses(running: true, advanced: false))
        #expect(ComposerBar.showsProcesses(running: true, advanced: true))
        #expect(!ComposerBar.showsProcesses(running: false, advanced: true))
    }
}

/// Mac chat: a running reply's line under the name.
struct ReplyNameLineTests {
    private let since = Date(timeIntervalSince1970: 1_000_000)

    private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    /// Offline or reconnecting the link says so; then Paused; then the reply; then background work.
    @Test func theLinkThenPausedThenTheReplyThenBackgroundWork() {
        let reply = WorkingRow.Words(text: "Working", since: since)
        #expect(
            NameLine.choose(link: .noNetwork, paused: false, reply: reply, workingSince: since, advanced: false)
                == .link(.noNetwork))
        #expect(NameLine.choose(link: nil, paused: true, reply: reply, workingSince: since, advanced: false) == .paused)
        #expect(
            NameLine.choose(link: nil, paused: false, reply: reply, workingSince: since, advanced: false)
                == .reply("Working", since: since))
        #expect(
            NameLine.choose(link: nil, paused: false, reply: reply, workingSince: nil, advanced: true)
                == .reply("Working", since: since))
    }

    /// A running reply's time: whole minutes, and nothing in its first minute.
    @Test(
        arguments: [
            (0.0, nil), (59, nil), (60, "1m"), (119, "1m"), (3_599, "59m"), (3_600, "1h"), (3_900, "1h 5m"),
        ] as [(TimeInterval, String?)])
    func theTimeIsInWholeMinutes(seconds: TimeInterval, shown: String?) {
        #expect(ReplyTimeWords.elapsed(seconds) == shown)
    }

    @Test func voiceOverSaysTheMinutes() {
        #expect(ReplyTimeWords.spokenElapsed(12 * 60 + 30) == "12 minutes")
        #expect(ReplyTimeWords.spokenElapsed(3_900) == "1 hour, 5 minutes")
        #expect(ReplyTimeWords.spokenElapsed(30) == nil)
    }

    #if os(macOS)
        /// The header's dot pulses while the Bot works and is still while its words come in.
        @Test func theDotPulsesForWorkingOnly() {
            #expect(ReplyNameLine.pulses(WorkingRow.working))
            #expect(!ReplyNameLine.pulses(WorkingRow.typing))
        }
    #endif

    /// The time changes on the minute the reply began, not every second.
    @Test func theTimeChangesOnTheNextWholeMinute() {
        let since = Date(timeIntervalSince1970: 1_000)
        #expect(ElapsedMinutes.nextChange(after: since, since: since) == since.addingTimeInterval(60))
        #expect(
            ElapsedMinutes.nextChange(after: since.addingTimeInterval(59), since: since) == since.addingTimeInterval(60)
        )
        #expect(
            ElapsedMinutes.nextChange(after: since.addingTimeInterval(60), since: since)
                == since.addingTimeInterval(120))
        let start = since.addingTimeInterval(75)
        let entries = Array(ElapsedMinutes(since: since).entries(from: start, mode: .normal).prefix(3))
        #expect(entries == [start, since.addingTimeInterval(120), since.addingTimeInterval(180)])
    }
}
