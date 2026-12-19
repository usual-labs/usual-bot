import Foundation
import HermesKit
import Testing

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
