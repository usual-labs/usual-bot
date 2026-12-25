import Foundation
import Testing

@testable import UsualUI

/// While you dictate, earlier words are ink and only the latest write is grey, then that
/// chunk turns ink 0.4 s after it lands. Reduce Motion lands it in ink at once.
@MainActor struct DictatedInkTests {
    private let t0 = Date(timeIntervalSinceReferenceDate: 0)

    @Test func aWriteLeavesEarlierWordsInkAndOnlyTheNewestGrey() {
        let first = DictatedInk.chunks(from: "", to: "Can you", existing: [], at: t0)
        let second = DictatedInk.chunks(
            from: "Can you", to: "Can you check", existing: first, at: t0.addingTimeInterval(0.5))
        let runs = DictatedInk.runs(second, at: t0.addingTimeInterval(0.5), reduceMotion: false)
        #expect(runs.map(\.text).joined() == "Can you check")
        #expect(runs.contains { $0.text == "Can you" && $0.settled })
        #expect(runs.contains { $0.text == " check" && !$0.settled })
        #expect(!runs.contains { $0.text == "Can you check" && !$0.settled })
    }

    @Test func aChunkTurnsInkFourTenthsAfterItLands() {
        let chunks = DictatedInk.chunks(from: "", to: "Can you", existing: [], at: t0)
        let later = DictatedInk.runs(chunks, at: t0.addingTimeInterval(0.4), reduceMotion: false)
        #expect(later == [DictatedInk.Run(text: "Can you", settled: true)])
    }

    @Test func reduceMotionLandsTheNewestChunkInInkAtOnce() {
        let chunks = DictatedInk.chunks(from: "", to: "Can you", existing: [], at: t0)
        let runs = DictatedInk.runs(chunks, at: t0, reduceMotion: true)
        #expect(runs == [DictatedInk.Run(text: "Can you", settled: true)])
    }

    @Test func aRewriteDrawsTheChangedTailAsNewest() {
        let first = DictatedInk.chunks(from: "", to: "Can you check", existing: [], at: t0)
        let rewritten = DictatedInk.chunks(
            from: "Can you check", to: "Can you checked", existing: first, at: t0.addingTimeInterval(0.5))
        let runs = DictatedInk.runs(rewritten, at: t0.addingTimeInterval(0.5), reduceMotion: false)
        #expect(runs.map(\.text).joined() == "Can you checked")
        #expect(runs.contains { $0.text.hasPrefix("Can you") && $0.settled })
        #expect(runs.last == DictatedInk.Run(text: "ed", settled: false))
        #expect(runs.filter { !$0.settled }.count == 1)
    }

    @Test func anEarlierChunkSettlesOnItsOwnClock() {
        let first = DictatedInk.chunks(from: "", to: "Can you", existing: [], at: t0)
        let second = DictatedInk.chunks(
            from: "Can you", to: "Can you check", existing: first, at: t0.addingTimeInterval(0.2))
        let atFirstSettle = DictatedInk.runs(second, at: t0.addingTimeInterval(0.4), reduceMotion: false)
        #expect(atFirstSettle.contains { $0.text == "Can you" && $0.settled })
        #expect(atFirstSettle.contains { $0.text == " check" && !$0.settled })
    }
}
