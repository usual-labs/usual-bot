import Testing

@testable import HermesKit
@testable import UsualUI

struct TranscriptWindowTests {
    private func items(_ ids: some Sequence<Int>) -> [TranscriptItem] {
        ids.map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
    }

    @Test func aLongConversationOpensOnItsNewestPage() {
        let items = items(0..<100)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items) == 100 - TranscriptWindow.first)
        #expect(window.start(in: self.items(0..<10)) == 0)
    }

    @Test func newMessagesDontPushTheTopOnesOut() {
        var window = TranscriptWindow()
        window.reset(items(0..<100))
        #expect(window.start(in: items(0..<130)) == 100 - TranscriptWindow.first)
    }

    @Test func scrollingUpAddsPagesUntilTheFirstMessage() {
        let page = TranscriptWindow.page
        let items = items(0..<(TranscriptWindow.first + page + 3))
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items) == page + 3)
        #expect(window.showEarlier(page, in: items) == true)
        #expect(window.start(in: items) == 3)
        #expect(window.showEarlier(page, in: items) == true)
        #expect(window.start(in: items) == 0)
        #expect(window.showEarlier(page, in: items) == false)
    }

    /// A scroll under way gets more at a time than what's built while nothing scrolls.
    @Test func earlierMessagesComeAsManyAtATimeAsAskedFor() {
        let items = items(0..<100)
        var window = TranscriptWindow()
        window.reset(items)
        let newest = 100 - TranscriptWindow.first
        #expect(window.showEarlier(2, in: items) == true)
        #expect(window.start(in: items) == newest - 2)
        #expect(window.showEarlier(6, in: items) == true)
        #expect(window.start(in: items) == newest - 8)
    }

    @Test func aPageAddedBeforeTheChatFinishedOpeningStays() {
        let items = items(0..<100)
        var window = TranscriptWindow()
        // A short newest page asks for more in its first layout, before the view's own setup runs.
        #expect(window.showEarlier(TranscriptWindow.page, in: items) == true)
        let start = window.start(in: items)
        window.hold(items)
        #expect(window.start(in: items) == start)
        // Without a page added, opening holds the newest one.
        var fresh = TranscriptWindow()
        fresh.hold(items)
        #expect(fresh.start(in: self.items(0..<130)) == 100 - TranscriptWindow.first)
    }

    @Test func aMessageASearchJumpedToStaysShown() {
        let items = items(0..<100)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items, including: 12) == 12)
        #expect(window.showEarlier(TranscriptWindow.page, in: items, including: 12) == true)
        #expect(window.start(in: items, including: 12) == max(12 - TranscriptWindow.page, 0))
    }

    @Test func undoingTheFirstMessageShownStartsAtTheNextOne() {
        var window = TranscriptWindow()
        window.reset(items(0..<(TranscriptWindow.first + 10)))
        #expect(window.start(in: items(Array(0..<10) + [11, 12])) == 10)
    }

    @Test func rowsBeforeTheStartAreLeftOutButTheCardsStay() {
        let items = items(0..<5)
        #expect(TranscriptView.rows(of: items, cardsAt: 5, from: 3).map(\.id) == [3, 4, -1, -2])
        // Cards that came after an item no longer shown still show.
        #expect(TranscriptView.rows(of: items, cardsAt: 1, from: 3).map(\.id) == [-2, 3, 4, -1])
    }

    /// Going to item 50 of 900 builds the message and a few either side of it, not the 850
    /// between it and the newest, which held the Mac for seconds.
    @Test func aJumpFarUpBuildsAWindowAroundTheMessage() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 50, in: items)
        let around = TranscriptWindow.around
        #expect(window.start(in: items, including: 50) == 50 - around)
        #expect(window.end(in: items) == 50 + around + 1)
        #expect(window.end(in: items) - window.start(in: items) <= 2 * around + 1)
        #expect(window.hasLater(in: items))
        // Going to it again, or to one already built, changes nothing.
        let built = window
        window.go(to: 52, in: items)
        #expect(window == built)
    }

    /// Tool lines Simple view hides make no rows, so they don't count toward those either side.
    @Test func theRowsAroundAJumpCountOnlyWhatsShown() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 500, in: items) { $0.id.isMultiple(of: 2) }
        let around = TranscriptWindow.around
        #expect(window.start(in: items) == 500 - 2 * around)
        #expect(window.end(in: items) == 500 + 2 * around + 1)
    }

    /// A message a little above what's built joins it, as scrolling up to it would.
    @Test func aJumpNearWhatsBuiltJoinsIt() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        let newest = 900 - TranscriptWindow.first
        window.go(to: newest - TranscriptWindow.near, in: items)
        #expect(window.start(in: items) == newest - TranscriptWindow.near)
        #expect(!window.hasLater(in: items))
        // One near the end of a window short of the newest extends it down to past the message.
        window.go(to: 100, in: items)
        let end = window.end(in: items)
        window.go(to: end + 3, in: items)
        #expect(window.start(in: items) == 100 - TranscriptWindow.around)
        #expect(window.end(in: items) == end + 3 + TranscriptWindow.around + 1)
    }

    /// A message a few from the newest builds down to them: nothing is left for a scroll to add.
    @Test func aJumpNearTheNewestRunsToTheEnd() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 0, in: items)
        window.go(to: 890, in: items)
        #expect(window.end(in: items) == 900)
        #expect(window.start(in: items) == 890 - TranscriptWindow.around)
    }

    /// Scrolling down from a jump far up adds later messages a lot at a time until the newest
    /// are built, and then runs to the end again, so new ones show as they come.
    @Test func scrollingDownFromAJumpReachesTheNewest() {
        var items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 50, in: items)
        var lots = 0
        while window.showLater(TranscriptWindow.page, in: items) { lots += 1 }
        #expect(lots <= 900 / TranscriptWindow.page)
        #expect(window.end(in: items) == 900)
        items += self.items(900..<905)
        #expect(window.end(in: items) == 905)
        #expect(window.start(in: items) == 50 - TranscriptWindow.around)
    }

    @Test func undoingTheLastMessageShownEndsAtTheOneBefore() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.go(to: 50, in: items)
        let last = window.end(in: items) - 1
        #expect(window.end(in: items.filter { $0.id != last }) == last)
    }

    /// The way back to the newest builds their page, not everything between.
    @Test func theNewestPageReplacesAWindowShortOfIt() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.go(to: 50, in: items)
        window.reset(items)
        #expect(window.start(in: items) == 900 - TranscriptWindow.first)
        #expect(!window.hasLater(in: items))
    }

    /// Short of the newest, what goes with them (the turn under way, the cards) isn't shown.
    @Test func rowsStopAtTheWindowsEndWithoutWhatsLive() {
        let items = items(0..<10)
        #expect(TranscriptView.rows(of: items, cardsAt: 10, from: 3, until: 6).map(\.id) == [3, 4, 5])
        #expect(TranscriptView.rows(of: items, cardsAt: 4, from: 3, until: 6).map(\.id) == [3, 4, 5])
    }

    /// The found message's highlight reaches only its own row; the rest hear nothing change.
    @Test func onlyTheRowShowingTheFoundMessageIsHighlighted() {
        #expect(RowHighlight.highlight(7, in: 7...7) == 7)
        #expect(RowHighlight.highlight(7, in: 5...9) == 7)
        #expect(RowHighlight.highlight(7, in: 8...8) == nil)
        #expect(RowHighlight.highlight(7, in: nil) == nil)
        #expect(RowHighlight.highlight(nil, in: 7...7) == nil)
    }
}
