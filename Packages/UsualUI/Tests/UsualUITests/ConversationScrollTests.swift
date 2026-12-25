import Foundation
import Testing

@testable import UsualUI

struct ConversationScrollTests {
    /// iPhone: the bars over the message box grow while you read a little way up. What was at the
    /// bottom of the screen stays there instead of going under them.
    @Test func lessRoomKeepsTheBottomLineInSight() {
        var state = ConversationScrollState()
        state.keepsBottomOnResize = true
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_000))
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 3_000, height: 580, offset: 2_000)) == 2_120)
        #expect(state.update(.init(contentHeight: 3_000, height: 580, offset: 2_120)) == nil)
        // The bars go again: back down, never past the end.
        #expect(state.update(.init(contentHeight: 3_000, height: 700, offset: 2_120)) == 2_000)
    }

    /// The Mac's window keeps what's at its top as it changes size.
    @Test func theMacKeepsTheTopOnResize() {
        var state = ConversationScrollState()
        state.keepsBottomOnResize = false
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_000))
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 3_000, height: 580, offset: 2_000)) == nil)
    }

    @Test func earlierMessagesAddedAboveKeepTheReaderOnTheSameMessage() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 500))
        #expect(state.nearsTop)
        state.addingAbove()
        // Asked once: the next page waits for this one's layout.
        #expect(!state.nearsTop)
        // Still scrolling: the same message stays put, 3,000 points further down.
        #expect(state.update(.init(contentHeight: 8_000, height: 700, offset: 480)) == 3_480)
        #expect(state.update(.init(contentHeight: 8_000, height: 700, offset: 3_480)) == nil)
        #expect(!state.nearsTop)
    }

    @Test func theNextPageWaitsUntilTheMoveForTheLastOneLands() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 100))
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_000, height: 700, offset: 100)) == 600)
        // The scroll view still reports where it was. Another page measured from there would undo
        // this one's move: the message being read jumped by a page.
        #expect(!state.nearsTop)
        #expect(state.update(.init(contentHeight: 2_000, height: 700, offset: 100)) == nil)
        #expect(!state.nearsTop)
        // Landed, a little further up by hand: near the top again, and the next page comes.
        _ = state.update(.init(contentHeight: 2_000, height: 700, offset: 590))
        #expect(state.nearsTop)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 2_600, height: 700, offset: 580)) == 1_180)
    }

    @Test func aMoveThatNeverLandsDoesntStopEarlierMessagesForGood() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 800))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_500, height: 700, offset: 100))
        state.addingAbove()
        _ = state.update(.init(contentHeight: 2_000, height: 700, offset: 100))
        _ = state.update(.init(contentHeight: 2_000, height: 700, offset: 40))
        #expect(!state.nearsTop)
        _ = state.scrollingByHand(false)
        #expect(state.nearsTop)
    }

    @Test func earlierMessagesWaitForAFingerToLift() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true, touching: true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 500))
        // On iPhone a move under a finger is undone by the drag: the reader saw a page further up,
        // which looked near the top again, and page after page came.
        #expect(!state.nearsTop)
        // Lifted and coasting: the move holds.
        _ = state.scrollingByHand(true)
        #expect(state.nearsTop)
    }

    /// The Mac keeps three screens ready above. Building them holds the main thread, which a
    /// mouse's wheel is scrolled from, so a scroll under way gets them only when it needs them.
    @Test func aScrollUnderWayGetsEarlierMessagesOnlyWithinAScreenOfTheTop() {
        var state = ConversationScrollState(reach: 3)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_400))
        #expect(!state.nearsTop)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 600))
        #expect(state.nearsTop)
        #expect(!state.earlierIsSpare)
        // The scroll stops two screens from the top: more are built, to have three ready.
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_400))
        _ = state.scrollingByHand(false)
        #expect(state.nearsTop)
        #expect(state.earlierIsSpare)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_200))
        #expect(!state.nearsTop)
    }

    /// The scroll view leaves what's shown where it is as messages come in above, so there's
    /// no move to wait for: only their layout.
    @Test func messagesAddedWhereNothingMovesAreWaitedForOnlyUntilTheyAreMeasured() {
        var state = ConversationScrollState(reach: 3)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 600))
        state.addingAbove(keepsPlace: true)
        #expect(!state.nearsTop)
        // Measured: the offset grew with the content, and nothing is asked to move.
        #expect(state.update(.init(contentHeight: 5_400, height: 700, offset: 1_000)) == nil)
        #expect(!state.nearsTop)
        _ = state.update(.init(contentHeight: 5_400, height: 700, offset: 500))
        #expect(state.nearsTop)
    }

    /// Rows that show nothing change no height, so nothing says they came in.
    @Test func messagesThatChangedNoHeightStopBeingWaitedFor() {
        var state = ConversationScrollState(reach: 3)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 600))
        state.addingAbove(keepsPlace: true)
        #expect(!state.nearsTop)
        #expect(state.addedAbove() == true)
        #expect(state.nearsTop)
        #expect(state.addedAbove() == false)
    }

    #if os(macOS)
        @Test func spareMessagesWaitForTheKeyboardAndMouseToRestAndForEachOther() throws {
            #expect(ScrollTracker.spareWait(sinceInput: 1, sinceBuilt: 1) == nil)
            let afterInput = try #require(ScrollTracker.spareWait(sinceInput: 0.1, sinceBuilt: 1))
            #expect(abs(afterInput - (ScrollTracker.inputPause - 0.1)) < 1e-9)
            let afterBuilding = try #require(ScrollTracker.spareWait(sinceInput: 1, sinceBuilt: 0.04))
            #expect(abs(afterBuilding - (ScrollTracker.buildPause - 0.04)) < 1e-9)
            // Whichever is longer.
            let both = try #require(ScrollTracker.spareWait(sinceInput: 0.05, sinceBuilt: 0.04))
            #expect(abs(both - (ScrollTracker.inputPause - 0.05)) < 1e-9)
        }
    #endif

    #if os(macOS)
        @Test func earlierMessagesComeInLotsTheSizeTheMomentAllows() {
            var state = ConversationScrollState(reach: 3)
            // The newest messages don't fill the screen: a chat's first page again, in one go.
            _ = state.update(.init(contentHeight: 500, height: 700, offset: 0))
            #expect(state.earlierLot == TranscriptWindow.first)
            // The screen is full: the rest are spare, a few at a time.
            _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 300))
            #expect(state.earlierLot == TranscriptWindow.spare)
            // A scroll by hand takes a page.
            _ = state.scrollingByHand(true)
            #expect(state.earlierLot == TranscriptWindow.page)
            _ = state.scrollingByHand(false)
            #expect(state.earlierLot == TranscriptWindow.spare)
        }
    #endif

    @Test func earlierMessagesWaitOnlyWhileTheScreenIsFull() {
        var state = ConversationScrollState()
        // Following the end over a full screen: nothing above is missing yet.
        _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 300))
        #expect(state.nearsTop)
        #expect(state.earlierCanWait)
        // Shorter than the screen: blank above, so they're needed now.
        _ = state.update(.init(contentHeight: 500, height: 700, offset: 0))
        #expect(state.nearsTop)
        #expect(!state.earlierCanWait)
        // Scrolled up by hand towards the top: the reader is about to reach them.
        _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 200))
        #expect(state.nearsTop)
        #expect(!state.earlierCanWait)
    }

    @Test func aShortConversationFollowingTheEndFillsUpWithEarlierMessages() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 300))
        #expect(state.nearsTop)
        state.addingAbove()
        // Following the end, the end is where it goes.
        #expect(state.update(.init(contentHeight: 4_000, height: 700, offset: 300)) == 3_300)
        _ = state.update(.init(contentHeight: 4_000, height: 700, offset: 3_300))
        #expect(!state.nearsTop)
    }

    @Test func aReloadDoesntLeaveEarlierMessagesWaitingForever() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 1_000, height: 700, offset: 300))
        state.addingAbove()
        // The reload shows the newest page again before the earlier one is laid out. With the same
        // newest messages it's just as tall, so no layout would ever say the page arrived.
        _ = state.reload(1)
        #expect(state.nearsTop)
    }

    @Test func aLateLayoutChangeCannotLeaveTheViewportBeyondTheMessages() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 10_000, height: 700, offset: 9_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 10_000, height: 700, offset: 8_000))
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        // A shorter reload, rewrap or folded card must not leave a screen of blank space.
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 8_000)) == 4_300)
    }

    @Test func returningFromAnotherAppEndsAnInterruptedGestureAndRepairsBlankSpace() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 8_000))
        #expect(state.resume() == 4_300)
        #expect(!state.isScrollingByHand)
    }

    @Test func readingOlderMessagesSurvivesNewRepliesAndReturningToTheApp() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 6_000, height: 700, offset: 1_500)) == nil)
        #expect(state.resume() == nil)
        #expect(!state.followsEnd)
    }

    @Test func followingTheEndHandlesGrowthAndChangesToTheMessageBox() {
        var state = ConversationScrollState()
        #expect(state.update(.init(contentHeight: 400, height: 700, offset: 0)) == nil)
        #expect(state.update(.init(contentHeight: 900, height: 700, offset: 0)) == 200)
        #expect(state.update(.init(contentHeight: 900, height: 500, offset: 200)) == 400)
        #expect(state.update(.init(contentHeight: 900, height: 500, offset: 400)) == nil)
    }

    @Test func draggingAndRubberBandingAreLeftAloneUntilTheGestureEnds() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 4_500)) == nil)
        #expect(state.scrollingByHand(false) == 4_300)
        #expect(state.followsEnd)
        _ = state.scrollingByHand(true)
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: -60)) == nil)
        #expect(state.scrollingByHand(false) == 0)
        #expect(!state.followsEnd)
    }

    @Test func reloadingUsesTheNewLayoutAndIgnoresAnUnmeasuredViewport() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        #expect(state.reload(1) == 4_300)
        #expect(state.update(.init(contentHeight: 8_000, height: 700, offset: 4_300)) == 7_300)
        #expect(state.update(.init(contentHeight: 0, height: 0, offset: 0)) == nil)
        #expect(state.viewport?.end == 7_300)
    }

    @Test func aMessageFoundBySearchStaysOnScreenWhenRepliesArrive() {
        var state = ConversationScrollState()
        state.leaveEnd(atReload: 0)
        // The first layout of a chat opened from search, then the jump to a message far up.
        #expect(state.update(.init(contentHeight: 50_000, height: 700, offset: 49_300)) == nil)
        #expect(state.update(.init(contentHeight: 50_000, height: 700, offset: 1_200)) == nil)
        #expect(state.update(.init(contentHeight: 50_400, height: 700, offset: 1_200)) == nil)
        #expect(!state.followsEnd)
    }

    @Test func aMessageFoundInHistoryJustLoadedIsntLostToTheReload() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 900, height: 700, offset: 200))
        // The history and the jump into it change together, and either handler may run first.
        state.leaveEnd(atReload: 1)
        #expect(state.reload(1) == nil)
        #expect(!state.followsEnd)
        #expect(state.update(.init(contentHeight: 6_000, height: 700, offset: 1_200)) == nil)
        // A later reload, such as reconnecting, opens at the newest message again.
        #expect(state.reload(2) == 5_300)
        #expect(state.followsEnd)
    }

    #if os(macOS)
        /// Jump to latest, or a message sent, after scrolling up: rows beyond the kept screens go.
        @Test func comingBackToTheEndAsksForTheKeptScreens() {
            var state = ConversationScrollState(reach: 3)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            _ = state.scrollingByHand(true)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 400))
            _ = state.scrollingByHand(false)
            #expect(!state.followsEnd)
            _ = state.jumpToEnd()
            #expect(state.followsEnd)
            let asked = state.takeKeptScreensAsk()
            #expect(asked)
            let again = state.takeKeptScreensAsk()
            #expect(!again)
        }

        /// Arriving at the end by scrolling asks once the gesture ends. Still scrolling does not.
        @Test func scrollingDownToTheEndAsksOnceTheGestureEnds() {
            var state = ConversationScrollState(reach: 3)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            _ = state.scrollingByHand(true)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 400))
            let whileUp = state.takeKeptScreensAsk()
            #expect(!whileUp)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            let whileScrolling = state.takeKeptScreensAsk()
            #expect(!whileScrolling)
            _ = state.scrollingByHand(false)
            #expect(state.followsEnd)
            let settled = state.takeKeptScreensAsk()
            #expect(settled)
        }

        /// A reader who scrolls up 60 pt and comes straight back asks for the kept screens.
        @Test func scrollingUpSixtyPointsAndBackAsksForTheKeptScreens() {
            var state = ConversationScrollState(reach: 3)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            _ = state.scrollingByHand(true)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_240))
            _ = state.scrollingByHand(false)
            #expect(!state.followsEnd)
            _ = state.scrollingByHand(true)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            _ = state.scrollingByHand(false)
            #expect(state.followsEnd)
            let asked = state.takeKeptScreensAsk()
            #expect(asked)
        }

        /// A kept chat hidden at its end gives rows beyond the kept screens back. Left scrolled up,
        /// it keeps them.
        @Test func aHiddenChatAtItsEndGivesRowsBackAndOneLeftScrolledUpDoesNot() {
            var atEnd = ConversationScrollState(reach: 3)
            _ = atEnd.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            #expect(atEnd.followsEnd)
            #expect(atEnd.givesRowsBackWhenHidden())
            var scrolled = ConversationScrollState(reach: 3)
            _ = scrolled.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
            _ = scrolled.scrollingByHand(true)
            _ = scrolled.update(.init(contentHeight: 5_000, height: 700, offset: 400))
            _ = scrolled.scrollingByHand(false)
            #expect(!scrolled.followsEnd)
            #expect(!scrolled.givesRowsBackWhenHidden())
        }

        /// Rows above the end are dropped only while following it, and only past the drop line.
        /// Touching the scroll, or reading further up, drops nothing. Four screens above an 700 pt
        /// window is short of `reach + 2`.
        @Test func rowsAboveTheEndAreDroppedOnlyPastTheDropLine() {
            var state = ConversationScrollState(reach: 3)
            _ = state.update(.init(contentHeight: 8_000, height: 700, offset: 7_300))
            #expect(state.mayDropRowsAbove())
            _ = state.scrollingByHand(true, touching: true)
            #expect(!state.mayDropRowsAbove())
            _ = state.scrollingByHand(false)
            var short = ConversationScrollState(reach: 3)
            _ = short.update(.init(contentHeight: 3_500, height: 700, offset: 2_800))
            #expect(!short.mayDropRowsAbove())
            _ = state.scrollingByHand(true)
            _ = state.update(.init(contentHeight: 8_000, height: 700, offset: 400))
            _ = state.scrollingByHand(false)
            #expect(!state.followsEnd)
            #expect(!state.mayDropRowsAbove())
        }
    #endif

    @Test func theWayBackShowsOnlyAwayFromTheEndAndNotesWhatArrived() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        state.arrived(atReload: 0)
        #expect(!state.isAwayFromEnd)
        #expect(!state.hasNewBelow)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        #expect(state.isAwayFromEnd)
        state.arrived(atReload: 0)
        #expect(state.hasNewBelow)
        // Taking the way back follows the end again and forgets what was new.
        #expect(state.jumpToEnd() == 4_300)
        #expect(state.followsEnd)
        #expect(!state.hasNewBelow)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        #expect(!state.isAwayFromEnd)
    }

    /// A chat opened at its first unread message a little above the end showed the arrow over the
    /// last card's buttons, with nothing much below to go back to.
    @Test func theWayBackWaitsUntilAQuarterOfAPageIsBelow() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_150))
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        #expect(!state.isAwayFromEnd)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_100))
        #expect(state.isAwayFromEnd)
    }

    @Test func thePillCountsMessagesFromOthersThatCameWhileYouReadAbove() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        state.received(.init(load: 1, count: 4))
        // Following the end, what arrives is in sight.
        state.received(.init(load: 1, count: 5))
        #expect(state.newMessagesBelow == 0)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        state.received(.init(load: 1, count: 6))
        state.received(.init(load: 1, count: 7))
        #expect(state.newMessagesBelow == 2)
        #expect(state.chrome.newMessagesBelow == 2)
        // A reload holds other messages: none of them is news.
        state.leaveEnd(atReload: 2)
        state.received(.init(load: 2, count: 30))
        #expect(state.newMessagesBelow == 2)
        state.received(.init(load: 2, count: 31))
        #expect(state.newMessagesBelow == 1)
        // Back at the end, they've been seen; the next one away counts from there.
        _ = state.jumpToEnd()
        #expect(state.newMessagesBelow == 0)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        state.received(.init(load: 2, count: 32))
        #expect(state.newMessagesBelow == 1)
    }

    @Test func dismissingThePillKeepsTheReaderWhereTheyAre() {
        var state = ConversationScrollState()
        state.received(.init(load: 0, count: 3))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        state.arrived(atReload: 0)
        state.arrived(atReload: 0)
        state.received(.init(load: 0, count: 5))
        #expect(state.newMessagesBelow == 2)
        state.dismissNew()
        #expect(state.newMessagesBelow == 0)
        #expect(!state.hasNewBelow)
        #expect(state.isAwayFromEnd)
        state.received(.init(load: 0, count: 6))
        #expect(state.newMessagesBelow == 1)
    }

    @Test func scrollingThroughTheMiddleLeavesWhatTheChatDrawsAlone() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        let chrome = state.chrome
        #expect(chrome.isAwayFromEnd)
        for offset in stride(from: 2_990, through: 1_000, by: -10) {
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: CGFloat(offset)))
            #expect(state.chrome == chrome)
        }
    }

    @Test func scrollingBackDownByHandHidesTheWayBack() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        state.arrived(atReload: 0)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_280))
        _ = state.scrollingByHand(false)
        #expect(state.followsEnd)
        #expect(!state.isAwayFromEnd)
        #expect(!state.hasNewBelow)
    }

    /// After a jump far up, the end of what's built isn't the conversation's: scrolling down to
    /// it doesn't follow it, the way back stays, and later messages are asked for.
    @Test func theEndOfAWindowShortOfTheNewestIsntTheEnd() {
        var state = ConversationScrollState(reach: 3)
        state.leaveEnd(atReload: 0)
        state.endIsBuilt = false
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 1_000))
        #expect(state.isAwayFromEnd)
        #expect(state.nearsBottom)
        state.addingBelow()
        // Asked once: the next lot waits for this one to be measured.
        #expect(!state.nearsBottom)
        // They came in below: nothing moves for them.
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 1_000)) == nil)
        #expect(state.nearsBottom)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_400, height: 700, offset: 2_700))
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        #expect(state.isAwayFromEnd)
        // The newest built: the end is the conversation's again.
        state.endIsBuilt = true
        _ = state.scrollingByHand(true)
        _ = state.scrollingByHand(false)
        #expect(state.followsEnd)
        #expect(!state.nearsBottom)
    }

    /// A lot that changed no height (rows that show nothing) stops being waited for.
    @Test func laterMessagesThatChangedNoHeightStopBeingWaitedFor() {
        var state = ConversationScrollState(reach: 3)
        state.leaveEnd(atReload: 0)
        state.endIsBuilt = false
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_000))
        state.addingBelow()
        #expect(!state.nearsBottom)
        let waited = state.addedBelow()
        #expect(waited)
        #expect(state.nearsBottom)
        let waitedAgain = state.addedBelow()
        #expect(!waitedAgain)
    }

    @Test func aMessageFoundBySearchOffersTheWayBack() {
        var state = ConversationScrollState()
        state.leaveEnd(atReload: 0)
        _ = state.update(.init(contentHeight: 50_000, height: 700, offset: 1_200))
        #expect(state.isAwayFromEnd)
    }

    @Test func historyLoadedForASearchResultIsntNewBelow() {
        var state = ConversationScrollState()
        state.arrived(atReload: 0)
        state.leaveEnd(atReload: 1)
        _ = state.update(.init(contentHeight: 50_000, height: 700, offset: 1_200))
        // The longer transcript comes with the load, before or after the jump.
        state.arrived(atReload: 1)
        #expect(!state.hasNewBelow)
        state.arrived(atReload: 1)
        #expect(state.hasNewBelow)
    }

    @Test func sendingBringsTheEndBackWhereverYouHadScrolled() {
        var state = ConversationScrollState()
        #expect(state.sent(.init(load: 1, count: 3)) == nil)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        #expect(state.sent(.init(load: 1, count: 4)) == 4_300)
        #expect(state.followsEnd)
    }

    @Test func sendingOutranksAScrollStillUnderWay() {
        var state = ConversationScrollState()
        _ = state.sent(.init(load: 1, count: 3))
        // Fingers still rest on the trackpad, the scroll still coasts, or its last phase never came.
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        #expect(state.sent(.init(load: 1, count: 4)) == 4_300)
        // Your message and the reply are followed as they're laid out.
        #expect(state.update(.init(contentHeight: 5_100, height: 700, offset: 4_300)) == 4_400)
        _ = state.update(.init(contentHeight: 5_100, height: 700, offset: 4_400))
        // The scroll's end, when it comes, doesn't take you away again.
        #expect(state.scrollingByHand(false) == nil)
        #expect(state.followsEnd)
    }

    @Test func theWayBackWorksWhileTheScrollStillCoasts() {
        var state = ConversationScrollState()
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 1_500))
        #expect(state.isAwayFromEnd)
        #expect(state.jumpToEnd() == 4_300)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.scrollingByHand(false)
        #expect(state.followsEnd)
        #expect(!state.isAwayFromEnd)
    }

    @Test func aReloadOrAnUndoIsntSending() {
        var state = ConversationScrollState()
        _ = state.sent(.init(load: 1, count: 3))
        state.leaveEnd(atReload: 2)
        _ = state.update(.init(contentHeight: 50_000, height: 700, offset: 1_200))
        // History loaded for a search result holds more of your messages; the result stays put.
        #expect(state.sent(.init(load: 2, count: 40)) == nil)
        #expect(state.sent(.init(load: 2, count: 39)) == nil)
        #expect(!state.followsEnd)
    }
}

struct KeptSpaceTests {
    @Test func theSpaceKeptAtTheEndGoesOnlyOnceItIsOutOfSight() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        let start = state.releases
        _ = state.scrollingByHand(true)
        // Just above the end, the space may still show.
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_100))
        #expect(state.releases == start)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        #expect(state.releases == start + 1)
        // Once, not on every frame of the scroll.
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_000))
        #expect(state.releases == start + 1)
    }

    @Test func aReloadOrAnUndoLetsTheSpaceGo() {
        var state = ConversationScrollState()
        _ = state.sent(MessageCount(load: 1, count: 3))
        let start = state.releases
        _ = state.sent(MessageCount(load: 1, count: 4))
        #expect(state.releases == start)
        _ = state.sent(MessageCount(load: 1, count: 3))
        #expect(state.releases == start + 1)
        _ = state.reload(2)
        #expect(state.releases == start + 2)
    }
}

#if os(macOS)
    import AppKit
    import SwiftUI

    @MainActor
    struct GrowsOnlyTests {
        @Observable final class Rows {
            var height: CGFloat = 500
            var release = 0
            /// Stands in for the conversation's `arrival`: what's at its end.
            var end = 0
            /// Cards you can answer, still at the end.
            var cards = 0
            /// Their last laid-out height.
            var cardHeight: CGFloat = 0
        }

        struct Column: View {
            let rows: Rows
            var body: some View {
                GrowsOnly(
                    release: rows.release, end: [rows.end], cards: rows.cards, cardHeight: rows.cardHeight
                ) { Color.clear.frame(height: rows.height) }
                .frame(width: 300)
            }
        }

        private func height(_ view: NSHostingView<Column>) -> CGFloat {
            view.layoutSubtreeIfNeeded()
            return view.fittingSize.height
        }

        @Test func whatLeavesTheEndLeavesItsSpaceUntilItIsLetGo() {
            let rows = Rows()
            let view = NSHostingView(rootView: Column(rows: rows))
            view.frame = CGRect(x: 0, y: 0, width: 300, height: 800)
            #expect(height(view) == 500)
            rows.height = 400
            rows.end += 1
            #expect(height(view) == 500)
            // What arrives fills the space first.
            rows.height = 450
            #expect(height(view) == 500)
            rows.height = 600
            #expect(height(view) == 600)
            // More than the limit goes, as an undo can.
            rows.height = 100
            rows.end += 1
            #expect(height(view) == 100 + GrowsOnly.limit)
            rows.release += 1
            #expect(height(view) == 100)
        }

        /// Advanced view's question card at a narrow Mac pane is about 366 pt: taller than
        /// `GrowsOnly.limit`, so answering it used to drop the chat by the rest.
        @Test func aTallCardLeavingTheEndKeepsItsOwnHeight() {
            let rows = Rows()
            rows.cards = 1
            rows.cardHeight = 366
            let view = NSHostingView(rootView: Column(rows: rows))
            view.frame = CGRect(x: 0, y: 0, width: 300, height: 800)
            #expect(height(view) == 500)
            rows.height = 500 - 366
            rows.cards = 0
            rows.cardHeight = 0
            rows.end += 1
            #expect(height(view) == 500)
        }

        /// A card shorter than the limit already left all of its space: a wide window stays as today.
        @Test func aShortCardLeavingTheEndKeepsItsSpaceAsToday() {
            let rows = Rows()
            rows.cards = 1
            rows.cardHeight = 200
            let view = NSHostingView(rootView: Column(rows: rows))
            view.frame = CGRect(x: 0, y: 0, width: 300, height: 800)
            #expect(height(view) == 500)
            rows.height = 300
            rows.cards = 0
            rows.cardHeight = 0
            rows.end += 1
            #expect(height(view) == 500)
        }

        /// Opening a chat, an image above can load smaller or the transcript can reload shorter:
        /// nothing left the end, so nothing is kept there, or the chat opens over a blank.
        @Test func whatShrinksAboveTheEndKeepsNoSpace() {
            let rows = Rows()
            let view = NSHostingView(rootView: Column(rows: rows))
            view.frame = CGRect(x: 0, y: 0, width: 300, height: 800)
            #expect(height(view) == 500)
            rows.height = 300
            #expect(height(view) == 300)
            // Space kept for what left the end stays while something above shrinks too.
            rows.height = 250
            rows.end += 1
            #expect(height(view) == 300)
            rows.height = 200
            #expect(height(view) == 300)
        }

        /// The rows, as their own view: what they show redraws them without the view around them.
        struct Block: View {
            let rows: Rows
            var body: some View { Color.clear.frame(height: rows.height) }
        }

        /// On the Mac the rows are in a hosting view of their own, whose root the view around it
        /// builds: answering a card redraws the rows before that view has built the root again.
        @Test func theEndChangesInTheSameLayoutAsTheRows() {
            let rows = Rows()
            // Built here, as the view around it would, and not again.
            let view = NSHostingView(
                rootView: GrowsOnlyAtEnd(release: 0, end: { [rows.end] }) { Block(rows: rows) }.frame(width: 300))
            view.frame = CGRect(x: 0, y: 0, width: 300, height: 800)
            view.layoutSubtreeIfNeeded()
            #expect(view.fittingSize.height == 500)
            rows.height = 350
            rows.end += 1
            view.layoutSubtreeIfNeeded()
            #expect(view.fittingSize.height == 500)
        }
    }
#endif
