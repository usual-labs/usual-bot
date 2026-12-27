import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A chat opens on its latest messages and scrolling never adds older ones: those come only from
/// the Load earlier messages button. On `main`, `nearsTop` asks for more as you near the top.
struct LoadEarlierMessagesTests {
    private func items(_ ids: some Sequence<Int>) -> [TranscriptItem] {
        ids.map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
    }

    /// Scrolling up to the top of what's built must not ask for earlier rows.
    @Test func scrollingToTheTopDoesNotAskForEarlierRows() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 500))
        #expect(!state.nearsTop)
        _ = state.scrollingByHand(true, touching: true)
        _ = state.scrollingByHand(false)
        #expect(!state.nearsTop)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 0))
        #expect(!state.nearsTop)
    }

    @Test func aChatOpensOnItsLatestPageAndDoesNotFill() {
        let items = items(0..<320)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items) == 320 - TranscriptWindow.first)
        #expect(window.shownCount(in: items) == TranscriptWindow.first)
        #expect(window.hasEarlier(in: items))
        #expect(!window.needsFill(in: items))
    }

    /// 300 short messages: the chat opens on 24 of them, and one press shows 96.
    @Test func aLongChatOpensOnTwentyFourAndAPressShowsNinetySix() {
        let items = items(0..<300)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.shownCount(in: items) == 24)
        #expect(window.start(in: items) == 276)
        let pressed = window.loadEarlier(in: items)
        #expect(pressed)
        #expect(window.shownCount(in: items) == 96)
        #expect(window.start(in: items) == 204)
    }

    /// A press adds 72 shown rows, not a fill up to 150 and not a further 150.
    @Test func aPressAddsSeventyTwoRows() {
        #expect(TranscriptWindow.press == 72)
        let items = items(0..<320)
        var window = TranscriptWindow()
        window.reset(items)
        let pressed = window.loadEarlier(in: items)
        #expect(pressed)
        #expect(window.shownCount(in: items) == TranscriptWindow.first + TranscriptWindow.press)
        #expect(window.loaded == TranscriptWindow.first + TranscriptWindow.press)
    }

    @Test func pressesReachTheFirstMessage() {
        let items = items(0..<320)
        var window = TranscriptWindow()
        window.reset(items)
        var presses = 0
        while window.loadEarlier(in: items) { presses += 1 }
        #expect(presses > 1)
        #expect(window.start(in: items) == 0)
        #expect(!window.hasEarlier(in: items))
        let again = window.loadEarlier(in: items)
        #expect(!again)
    }

    @Test func aChatNoLongerThanTheOpeningPageHasNoButton() {
        let items = items(0..<TranscriptWindow.first)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(window.start(in: items) == 0)
        #expect(!window.hasEarlier(in: items))
        let short = self.items(0..<(TranscriptWindow.first - 1))
        var small = TranscriptWindow()
        small.reset(short)
        #expect(!small.hasEarlier(in: short))
        let longer = self.items(0..<(TranscriptWindow.first + 1))
        var page = TranscriptWindow()
        page.reset(longer)
        #expect(page.hasEarlier(in: longer))
    }

    @Test func aJumpGrowsToTheTargetAndTwentyAbove() {
        let items = items(0..<400)
        var window = TranscriptWindow()
        window.reset(items)
        window.go(to: 40, in: items, apart: false)
        #expect(window.start(in: items, including: 40) == 40 - TranscriptWindow.jumpPad)
    }

    @Test func simpleViewCountsOnlyShownRowsAndNeverSplitsAnExchange() {
        var items = (0..<220).map { TranscriptItem(id: $0, content: .user("\($0)")) }
        items[68] = TranscriptItem(
            id: 68, content: .botMessage(from: "Forge", text: "Look", isNote: false))
        items[69] = TranscriptItem(id: 69, content: .activity([]))
        items[70] = TranscriptItem(id: 70, content: .user("after"))
        items[80] = TranscriptItem(id: 80, content: .activity([]))
        let exchanges = BotExchange.all(in: items)
        let simple = TranscriptWindow.shown(in: items, showingTools: false, keeping: [], exchanges: exchanges)
        let advanced = TranscriptWindow.shown(in: items, showingTools: true, keeping: [], exchanges: exchanges)
        var window = TranscriptWindow()
        window.reset(items)
        let start = window.start(in: items, shown: simple, exchanges: exchanges)
        #expect(!exchanges.contains { $0.items.contains(start) && $0.items.lowerBound != start })
        #expect(window.shownCount(in: items, shown: simple, exchanges: exchanges) == TranscriptWindow.first)
        #expect(!simple(80))
        #expect(simple(68) && !simple(69))
        var tools = TranscriptWindow()
        tools.reset(items)
        #expect(tools.shownCount(in: items, shown: advanced, exchanges: exchanges) == TranscriptWindow.first)
        #expect(advanced(80))
    }

    @Test func jumpToLatestReturnsToTheNewestPage() {
        let items = items(0..<320)
        var window = TranscriptWindow()
        window.reset(items)
        _ = window.loadEarlier(in: items)
        window.showNewest(items)
        #expect(window.loaded == TranscriptWindow.first)
        #expect(window.shownCount(in: items) == TranscriptWindow.first)
    }

    /// No rows are added above while a finger is down or the view is coasting.
    @Test func rowsAreNotAddedAboveWhileTheScrollIsMoving() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        #expect(!state.mayAddEarlier)
        _ = state.scrollingByHand(true, touching: true)
        #expect(!state.mayAddEarlier)
        _ = state.scrollingByHand(false)
        #expect(state.mayAddEarlier)
    }

    /// The fill itself never shows Loading. That word is only for a press of the button.
    @Test func aFortyMessageChatNeverShowsLoading() {
        let items = items(0..<40)
        var window = TranscriptWindow()
        window.reset(items)
        #expect(!window.needsFill(in: items))
        let long = self.items(0..<320)
        var filling = TranscriptWindow()
        filling.reset(long)
        #expect(!filling.needsFill(in: long))
    }

    /// The pill's pressable row: 44 pt on iPhone, 28 pt on the Mac.
    @Test func theButtonHitRowMatchesThePlatform() {
        #if os(iOS)
            #expect(LoadEarlierMessagesButton.hitHeight == 44)
            #expect(LoadEarlierMessagesButton.pillHeight == 30)
        #else
            #expect(LoadEarlierMessagesButton.hitHeight == 28)
            #expect(LoadEarlierMessagesButton.pillHeight == 22)
        #endif
    }

    /// iPhone: rows coming in above while a scroll is under way must not move the offset.
    @Test func rowsComingInAboveDoNotMoveAScrollUnderWay() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 500))
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 8_000, height: 700, offset: 480)) == nil)
        _ = state.scrollingByHand(true, touching: true)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 9_000, height: 700, offset: 470)) == nil)
    }

    /// At the top at rest, the rest of the window arrives above and the rows on screen stay.
    @Test func restingAtTheBuiltEdgeKeepsTheRowsOnScreen() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 0))
        _ = state.scrollingByHand(false)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 0)) == 900)
    }

    /// A fill lot that was never measured: giving up clears the wait, so a later growth of the
    /// last row is not taken for rows above and the offset stays.
    @Test func aGiveUpFollowedByAGrowingLastRowDoesNotMoveTheView() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 2_000, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.scrollingByHand(false)
        state.addingAbove()
        #expect(state.waitingForAbove)
        _ = state.addedAbove()
        #expect(!state.waitingForAbove)
        #expect(state.update(.init(contentHeight: 2_100, height: 700, offset: 800)) == nil)
    }

    /// A lot whose height landed while the scroll was still moving keeps its correction for rest.
    @Test func aLotThatLandsWhileMovingIsCorrectedOnceTheScrollRests() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 0))
        _ = state.scrollingByHand(true)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 0)) == nil)
        #expect(state.waitingForAbove)
        #expect(state.scrollingByHand(false) == 900)
        #expect(!state.waitingForAbove)
    }

    /// Nothing fills in, at the bottom or away from it.
    @Test func theFillDoesNotRun() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        #expect(!state.mayFillEarlier)
        _ = state.scrollingByHand(true)
        #expect(!state.mayFillEarlier)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 500))
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        #expect(!state.mayFillEarlier)
    }

    /// A press at the top keeps the row that was under the button, so older rows land above it.
    @Test func aPressAtTheTopKeepsTheRowUnderTheButton() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 0))
        _ = state.scrollingByHand(false)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 0)) == 900)
    }

    /// Rows added above can take their height over more than one layout: a picture pile is a
    /// placeholder, then its own size. Each later growth must keep the same row in sight.
    /// On `main` the first growth clears the wait, so the second returns nil.
    @Test func laterGrowthOfRowsAddedAboveKeepsThePlace() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 0))
        _ = state.scrollingByHand(false)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 0)) == 900)
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 900)) == nil)
        #expect(state.update(.init(contentHeight: 2_800, height: 700, offset: 900)) == 1_300)
        #expect(state.update(.init(contentHeight: 2_800, height: 700, offset: 1_300)) == nil)
    }

    /// Scrolling up through newly added rows: a row above the fold taking its height must
    /// not move what the scroll did not ask for. The correction waits for rest, as the first
    /// growth does, then lands.
    @Test func laterGrowthWhileScrollingUpIsCorrectedWhenTheScrollRests() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 0))
        _ = state.scrollingByHand(false)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 0)) == 900)
        #expect(state.update(.init(contentHeight: 2_400, height: 700, offset: 900)) == nil)
        _ = state.scrollingByHand(true, touching: true)
        _ = state.update(.init(contentHeight: 2_400, height: 700, offset: 700))
        #expect(state.update(.init(contentHeight: 2_800, height: 700, offset: 680)) == nil)
        #expect(state.scrollingByHand(false) == 1_080)
    }

    /// A programmatic scroll from the end to the top of the window, with no rows coming in,
    /// asks for no correction: each report's offset is the scroll's own.
    @Test func aScrollToTheTopAsksForNoCorrection() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        var offset: CGFloat = 4_300
        while offset > 0 {
            offset = max(offset - 400, 0)
            #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: offset)) == nil)
        }
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 0)) == nil)
    }
}

struct OfflineCacheItemLimitTests {
    @Test func theOfflineCacheKeepsTheNewestHundredAndFiftyItems() {
        #expect(CachedThread.itemLimit == 150)
    }
}
