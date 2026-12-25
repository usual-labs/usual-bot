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

    /// iPhone's path (`jumpsApart` off there): a far jump builds every row from the message down
    /// to the newest, as it always has, and nothing is left for scrolling down to add.
    @Test func onIPhoneAFarJumpBuildsTheRowsBetweenAsBefore() {
        let items = items(0..<900)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 50, in: items, apart: false)
        #expect(window.start(in: items, including: 50) == 50)
        #expect(window.end(in: items) == items.count)
        #expect(!window.hasLater(in: items))
        let rows = TranscriptView.rows(
            of: items, cardsAt: items.count, from: window.start(in: items, including: 50),
            until: window.hasLater(in: items) ? window.end(in: items) : nil)
        #expect(rows.compactMap(\.items).map(\.count).reduce(0, +) == 850)
        #if os(macOS)
            #expect(TranscriptWindow.jumpsApart)
        #else
            #expect(!TranscriptWindow.jumpsApart)
        #endif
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

    /// Item IDs don't rise down the chat: a message placed earlier (sent from another device, or
    /// from the outbox) takes the next ID. The window holds its own first and last items by ID
    /// and finds them where they are, not wherever IDs below or above theirs end.
    @Test func idsThatDontRiseDownTheChatKeepTheWindowWhereItIs() {
        let items = items(Array(0..<50) + [900] + Array(50..<900))
        var window = TranscriptWindow()
        window.reset(items)
        // 44 is at 44: its window ends at 50, which holds 900.
        window.go(to: 44, in: items)
        #expect(window.end(in: items) == 44 + TranscriptWindow.around + 1)
        #expect(window.hasLater(in: items))
        // 55 is at 56: its window starts at 50, which holds 900.
        window.reset(items)
        window.go(to: 55, in: items)
        #expect(window.start(in: items) == 56 - TranscriptWindow.around)
        #expect(window.end(in: items) == 56 + TranscriptWindow.around + 1)
        // With 900 gone, the item now in its place starts the window.
        let undone = items.filter { $0.id != 900 }
        #expect(window.start(in: undone) == 50)
        // Scrolling down from 44 adds a lot at a time, by place, to the newest.
        window.reset(items)
        window.go(to: 44, in: items)
        var lots = 0
        while window.showLater(TranscriptWindow.page, in: items) {
            lots += 1
            // The last lot takes the newest page with it (`setLast`).
            let end = window.end(in: items)
            #expect(end <= 51 + lots * TranscriptWindow.page || end == items.count)
        }
        #expect(window.end(in: items) == items.count)
    }

    /// The way back from a window short of the newest (its button, End, a message you send)
    /// builds their page only, not up to the NEW line the chat opened at, which may be anywhere
    /// above. As the chat opens, the line is kept in what's built.
    @Test func theWayBackDoesntReachUpToTheNewLine() {
        let items = items(0..<900)
        let line = 300
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items, including: line) == line)
        window.go(to: 50, in: items)
        window.showNewest(items)
        #expect(window.start(in: items, including: line) == 900 - TranscriptWindow.first)
        #expect(!window.hasLater(in: items))
        // A jump after that is kept in view again.
        window.go(to: 880, in: items)
        #expect(window.start(in: items, including: 870) == 870)
    }

    /// The threshold between joining what's built and a window of its own, at its edges.
    @Test func aJumpJoinsWhatsBuiltUpToNearAndNoFurther() {
        let items = items(0..<900)
        let near = TranscriptWindow.near
        let around = TranscriptWindow.around
        let newest = 900 - TranscriptWindow.first
        // Above: `near` up joins, one more starts a window.
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: newest - near, in: items)
        #expect(window.start(in: items) == newest - near)
        #expect(!window.hasLater(in: items))
        window.reset(items)
        window.go(to: newest - near - 1, in: items)
        #expect(window.start(in: items) == newest - near - 1 - around)
        #expect(window.end(in: items) == newest - near - 1 + around + 1)
        // Below a window's end: fewer than `near` past it extends it, `near` starts a window.
        window.go(to: 100, in: items)
        let end = window.end(in: items)
        var extended = window
        extended.go(to: end + near - 1, in: items)
        #expect(extended.start(in: items) == 100 - around)
        #expect(extended.end(in: items) == end + near - 1 + around + 1)
        window.go(to: end + near, in: items)
        #expect(window.start(in: items) == end + near - around)
        #expect(window.end(in: items) == end + near + around + 1)
    }

    /// A message within `around` of the first: its window starts at the first.
    @Test func aJumpNearTheFirstMessageStartsAtIt() {
        let items = items(0..<900)
        let around = TranscriptWindow.around
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 3, in: items)
        #expect(window.start(in: items) == 0)
        #expect(window.end(in: items) == 3 + around + 1)
        window.reset(items)
        window.go(to: 0, in: items)
        #expect(window.start(in: items) == 0)
        #expect(window.end(in: items) == around + 1)
        let earlier = window.showEarlier(TranscriptWindow.page, in: items)
        #expect(!earlier)
    }

    /// Coming back to the end after scrolling up: the newest page, even when nothing later was
    /// missing. Rooms use the same window.
    @Test func comingBackToTheEndKeepsTheNewestPage() {
        let items = items(0..<100)
        var window = TranscriptWindow()
        window.reset(items)
        while window.showEarlier(TranscriptWindow.page, in: items) {}
        #expect(window.start(in: items) == 0)
        window.backAtEnd(items)
        #expect(window.start(in: items) == 100 - TranscriptWindow.first)
        #expect(!window.hasLater(in: items))
        // The reader can scroll up again, page by page.
        let earlier = window.showEarlier(TranscriptWindow.page, in: items)
        #expect(earlier)
        #expect(window.start(in: items) == 100 - TranscriptWindow.first - TranscriptWindow.page)
    }

    /// Coming back to the end is the way back: the newest page, and not up to a NEW line or a
    /// search hit far above, which would build every row between. A jump after that is kept in
    /// view again, as after the way back. As the chat opens, the line is kept (`reset`).
    @Test func aSearchJumpAndTheNewLineStayAfterComingBackToTheEnd() {
        let items = items(0..<100)
        let line = 40
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items, including: line) == line)
        while window.showEarlier(TranscriptWindow.page, in: items) {}
        window.backAtEnd(items)
        let newest = 100 - TranscriptWindow.first
        #expect(window.start(in: items, including: 12) == newest)
        #expect(window.start(in: items, including: line) == newest)
        // Near the newest page, a jump joins what's shown, as after the way back.
        window.go(to: newest - 4, in: items)
        #expect(window.start(in: items, including: newest - 4) == newest - 4)
        // iPhone's jump doesn't make a window of its own: what's shown widens to the message.
        window.backAtEnd(items)
        window.go(to: 10, in: items, apart: false)
        #expect(window.start(in: items, including: 10) == 10)
    }

    /// Undo can remove the first item the newest page was held at.
    @Test func undoAfterComingBackToTheEndStartsAtTheItemNowThere() {
        var window = TranscriptWindow()
        let opened = items(0..<40)
        window.reset(opened)
        while window.showEarlier(TranscriptWindow.page, in: opened) {}
        window.backAtEnd(opened)
        let first = 40 - TranscriptWindow.first
        let without = items((0..<40).filter { $0 != first })
        #expect(window.start(in: without) == first)
    }

    /// While the reader stays at the end, rows well above the newest page are given back, down
    /// to the bound. Scrolled up, or still scrolling, nothing is dropped. Rooms use the same window.
    @Test func stayingAtTheEndDropsRowsWellAboveTheNewestPage() {
        let items = items(0..<200)
        var window = TranscriptWindow()
        window.reset(items)
        while window.showEarlier(TranscriptWindow.page, in: items) {}
        #expect(window.start(in: items) == 0)
        let dropped = window.dropAboveNewestPage(in: items, followingEnd: true, scrolling: false)
        #expect(dropped > 0)
        let kept = items.count - window.start(in: items)
        #expect(kept <= TranscriptWindow.first + TranscriptWindow.aboveEnd)
        #expect(kept >= TranscriptWindow.first)
        // The reader can scroll up again, page by page.
        let start = window.start(in: items)
        let earlier = window.showEarlier(TranscriptWindow.page, in: items)
        #expect(earlier)
        #expect(window.start(in: items) == start - TranscriptWindow.page)
        var reading = window
        while reading.showEarlier(TranscriptWindow.page, in: items) {}
        let before = reading.start(in: items)
        #expect(reading.dropAboveNewestPage(in: items, followingEnd: false, scrolling: false) == 0)
        #expect(reading.start(in: items) == before)
        #expect(reading.dropAboveNewestPage(in: items, followingEnd: true, scrolling: true) == 0)
        #expect(reading.start(in: items) == before)
    }

    /// Undo can remove the first item a drop left at the start.
    @Test func undoAfterDroppingRowsAboveTheEndStartsAtTheItemNowThere() {
        let opened = items(0..<200)
        var window = TranscriptWindow()
        window.reset(opened)
        while window.showEarlier(TranscriptWindow.page, in: opened) {}
        _ = window.dropAboveNewestPage(in: opened, followingEnd: true, scrolling: false)
        let first = window.start(in: opened)
        let without = items((0..<200).filter { $0 != first })
        #expect(window.start(in: without) == first)
    }

    /// The found message's highlight reaches only its own row; the rest hear nothing change. By
    /// the row's own items: an item placed earlier can have a higher ID than those after it, so
    /// the row of 50 and 900 isn't the range 50...900.
    @Test func onlyTheRowShowingTheFoundMessageIsHighlighted() {
        #expect(RowHighlight.highlight(7, in: [7]) == 7)
        #expect(RowHighlight.highlight(7, in: [5, 6, 7, 8, 9]) == 7)
        #expect(RowHighlight.highlight(7, in: [8]) == nil)
        #expect(RowHighlight.highlight(7, in: []) == nil)
        #expect(RowHighlight.highlight(nil, in: [7]) == nil)
        // IDs falling down the row: 900 was placed before 50.
        #expect(RowHighlight.highlight(900, in: [49, 900, 50]) == 900)
        #expect(RowHighlight.highlight(60, in: [900, 50]) == nil)
        #expect(RowHighlight.highlight(60, in: [50, 900]) == nil)
    }
}
