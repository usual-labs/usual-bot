#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    private let refresh = 1.0 / 60

    struct WheelGlideTests {
        @Test func whatTheWheelAsksForIsTakenUpAtTheRefreshAfterIt() {
            var glide = WheelGlide(at: 500)
            glide.ask(-40, at: 1.000, over: WheelGlide.step)
            glide.ask(-40, at: 1.010, over: WheelGlide.step)
            // A callback that came late has the next refresh's event too, which waits for it:
            // shown now, this refresh would move twice as far and the next not at all.
            glide.admit(until: 1.005, within: 0...1000)
            #expect(glide.advance(within: 0...1000) == 460)
            #expect(!glide.isSettled)
            glide.admit(until: 1.020, within: 0...1000)
            #expect(glide.advance(within: 0...1000) == 420)
            #expect(glide.isSettled)
        }

        @Test func aTurnStopsAtTheConversationsEnds() {
            var glide = WheelGlide(at: 30)
            glide.ask(-100, at: 1, over: 0)
            glide.admit(until: 1, within: 0...1000)
            #expect(glide.advance(within: 0...1000) == 0)
            glide.ask(5000, at: 2, over: 0)
            glide.admit(until: 2, within: 0...1000)
            #expect(glide.advance(within: 0...1000) == 1000)
        }

        /// Earlier messages come in above part way through a turn, and the conversation's offset
        /// grows by their height though nothing moved.
        @Test func aTurnGoesOnFromWhereTheConversationWasMoved() {
            var glide = WheelGlide(at: 200)
            glide.ask(-100, at: 1, over: WheelGlide.notch)
            glide.shift(by: 800)
            #expect(glide.position == 1000)
            glide.admit(until: 1, within: 0...2000)
            #expect(glide.advance(within: 0...2000) == 900)
        }

        @Test func aConversationThatGotShorterPullsTheTurnIn() {
            var glide = WheelGlide(at: 900)
            glide.ask(50, at: 1, over: 0)
            glide.admit(until: 1, within: 0...1000)
            #expect(glide.advance(within: 0...600) == 600)
        }

        @Test func aTurnCarriedOnStartsWithWhatTheWheelHadAskedFor() {
            var glide = WheelGlide(at: 500)
            glide.ask(30, at: 1, over: WheelGlide.step)
            glide.ask(20, at: 1.01, over: WheelGlide.step)
            #expect(glide.rest() == 50)
            #expect(glide.isSettled)
            glide.admit(until: 2, within: 0...1000)
            #expect(glide.advance(within: 0...1000) == 500)
        }

        @Test func aMoveShowsOverTheTimeLastAskedFor() {
            var glide = WheelGlide(at: 500)
            glide.ask(40, at: 1, over: WheelGlide.notch)
            #expect(glide.time == WheelGlide.notch)
            // With Reduce Motion a notch is a jump.
            glide.ask(40, at: 1.1, over: 0)
            #expect(glide.time == 0)
        }
    }

    struct WheelPaceTests {
        @Test func aSteadyTurnsPaceIsHowFarItGoesInARefresh() throws {
            var pace = WheelPace()
            for event in 0..<5 { pace.add(-60, at: 1 + Double(event) * refresh) }
            let step = try #require(pace.step(over: refresh))
            #expect(abs(step + 60) < 0.001)
        }

        /// The system makes waiting events into one, which then stands for all their time.
        @Test func eventsMadeIntoOneCountForTheirWholeTime() throws {
            var pace = WheelPace()
            pace.add(-60, at: 1)
            pace.add(-180, at: 1 + 3 * refresh)
            pace.add(-60, at: 1 + 4 * refresh)
            let step = try #require(pace.step(over: refresh))
            #expect(abs(step + 60) < 0.001)
        }

        @Test func aNotchOrTwoIsNoPace() {
            var pace = WheelPace()
            pace.add(-60, at: 1)
            pace.add(-60, at: 1.016)
            #expect(pace.step(over: refresh) == nil)
        }

        @Test func aTurnThatChangedDirectionIsNoPace() {
            var pace = WheelPace()
            for event in 0..<3 { pace.add(-60, at: 1 + Double(event) * refresh) }
            pace.add(60, at: 1 + 3 * refresh)
            #expect(pace.step(over: refresh) == nil)
        }

        @Test func aWheelThatStoppedInBetweenIsNoPace() {
            var pace = WheelPace()
            pace.add(-60, at: 1)
            pace.add(-60, at: 1.3)
            pace.add(-60, at: 1.31)
            #expect(pace.step(over: refresh) == nil)
        }

        @Test func onlyTheLastMomentsCount() throws {
            var pace = WheelPace()
            // Slow at first, then three times as fast.
            for event in 0..<6 { pace.add(-20, at: 1 + Double(event) * refresh) }
            for event in 6..<12 { pace.add(-60, at: 1 + Double(event) * refresh) }
            let step = try #require(pace.step(over: refresh))
            #expect(abs(step + 60) < 0.001)
        }
    }

    struct WheelAheadTests {
        private func ahead(moves count: Int, from first: Double = 10) -> (WheelAhead, [WheelAhead.Move]) {
            var ahead = WheelAhead()
            let moves = (0..<count).map {
                ahead.plan(-60, at: -60, for: first + Double($0) * refresh, lasting: refresh, now: first - 0.01)
            }
            return (ahead, moves)
        }

        @Test func eventsThatComeLateAskForWhatWasShownAlready() {
            var (ahead, _) = ahead(moves: 3)
            #expect(ahead.owed == -180)
            #expect(ahead.take(-60, since: 9.98, at: 9.99) == 0)
            #expect(ahead.take(-60, since: 9.99, at: 10.005) == 0)
            #expect(ahead.owed == -60)
        }

        /// The moves stood for the events made up to the refresh before the last of them. An
        /// event from after that is the wheel's own again, and whatever was shown beyond what
        /// the wheel asked for stays shown.
        @Test func anEventFromAfterTheMovesIsPartlyItsOwn() {
            var (ahead, _) = ahead(moves: 3)
            _ = ahead.take(-60, since: 9.98, at: 9.99)
            _ = ahead.take(-60, since: 9.99, at: 10.005)
            // Made from 10.005 to 10.030; the moves covered events up to 10.0167.
            let rest = ahead.take(-60, since: 10.005, at: 10.03)
            #expect(abs(rest + 32) < 0.01)
            #expect(ahead.owed == 0)
            #expect(ahead.take(-60, since: 10.03, at: 10.05) == -60)
        }

        @Test func aTurnThatStoppedStaysWhereItWasCarriedTo() {
            var (ahead, _) = ahead(moves: 3)
            #expect(ahead.take(-60, since: 10.5, at: 10.6) == -60)
            #expect(ahead.owed == 0)
        }

        @Test func movesTakenBackGiveTheConversationItsPlaceBack() {
            var (ahead, moves) = ahead(moves: 4)
            // The first two are on their way to the screen.
            ahead.forget(before: moves[2].refresh)
            #expect(ahead.moves == Array(moves[2...]))
            #expect(ahead.reached == moves[1].refresh)
            let taken = ahead.drop(from: moves[2].refresh, lasting: refresh)
            #expect(taken.dropped == Array(moves[2...]))
            #expect(taken.back == -120)
            #expect(taken.extra == 0)
            #expect(ahead.owed == -120)
            #expect(ahead.moves.isEmpty)
        }

        /// The wheel's events were taken as shown ahead, and then the moves that showed them
        /// were taken back: what they asked for is asked for again.
        @Test func eventsCountedAgainstMovesTakenBackAreAskedForAgain() {
            var (ahead, moves) = ahead(moves: 2)
            #expect(ahead.take(-60, since: 9.97, at: 9.98) == 0)
            #expect(ahead.take(-60, since: 9.98, at: 9.99) == 0)
            let taken = ahead.drop(from: moves[0].refresh, lasting: refresh)
            #expect(taken.back == -120)
            #expect(taken.extra == -120)
            #expect(ahead.owed == 0)
        }

        @Test func movesSuitATurnAtTheirOwnPaceAndTheirOwnWay() {
            var none = WheelAhead()
            #expect(none.keeps(-60))
            #expect(!none.opposes(60))
            #expect(none.take(-60, since: 1, at: 1.01) == -60)
            var (ahead, _) = ahead(moves: 1)
            #expect(ahead.keeps(-63))
            #expect(!ahead.keeps(-70))
            #expect(ahead.opposes(10))
            #expect(!ahead.opposes(-10))
            #expect(ahead.waits)
            ahead.cameIn()
            #expect(!ahead.waits)
        }

        @Test func everyMoveHasANameOfItsOwn() {
            let (_, moves) = ahead(moves: 3)
            #expect(Set(moves.map(\.key)).count == 3)
        }
    }

    struct RefreshClockTests {
        @Test func refreshesAreCountedOnFromTheLastOneHeard() {
            var clock = RefreshClock()
            #expect(clock.next(after: 5) == 5)
            clock.hear(next: 10, length: refresh)
            #expect(abs(clock.next(after: 9.99) - 10) < 1e-9)
            #expect(abs(clock.next(after: 10.001) - (10 + refresh)) < 1e-9)
            #expect(abs(clock.next(after: 10.04) - (10 + 3 * refresh)) < 1e-9)
        }

        /// A callback that comes late, after the main thread was busy, can give times half a
        /// refresh off the display's.
        @Test func aTimeThatDoesntFitWaitsForTheNextToAgree() {
            var clock = RefreshClock()
            clock.hear(next: 10, length: refresh)
            clock.hear(next: 10.025, length: refresh)
            #expect(abs(clock.next(after: 10.02) - (10 + 2 * refresh)) < 1e-9)
            // The next one fits the first again: the odd one out is forgotten.
            clock.hear(next: 10 + 3 * refresh, length: refresh)
            #expect(abs(clock.next(after: 10.051) - (10 + 4 * refresh)) < 1e-9)
            // Two in a row that fit each other are the display's.
            clock.hear(next: 10.075, length: refresh)
            clock.hear(next: 10.075 + refresh, length: refresh)
            #expect(abs(clock.next(after: 10.08) - (10.075 + refresh)) < 1e-9)
        }

        @Test func aDisplayWithAnotherRhythmStartsTheCountAgain() {
            var clock = RefreshClock()
            clock.hear(next: 10, length: refresh)
            clock.hear(next: 20.003, length: 1.0 / 120)
            #expect(clock.length == 1.0 / 120)
            #expect(abs(clock.next(after: 20.004) - (20.003 + 1.0 / 120)) < 1e-9)
        }
    }

    struct GlideTests {
        @Test func aMoveShowsLessOfWhatIsLeftAtEachRefresh() {
            let glide = Glide(next: 10, refresh: refresh, over: WheelGlide.step)
            // Half a refresh before the display's, so each refresh falls inside a part.
            #expect(glide.start == 10 - refresh / 2)
            #expect(glide.left.first == 1)
            #expect(glide.left.count == 6)
            #expect(zip(glide.left, glide.left.dropFirst()).allSatisfy { $1 < $0 })
            #expect(glide.left.allSatisfy { $0 > 0 })
            #expect(glide.refreshes == 6)
            #expect(abs(glide.end - (glide.start + 6 * refresh)) < 1e-9)
        }

        @Test func aJumpShowsAtItsRefresh() {
            let jump = Glide(next: 10, refresh: refresh, over: 0)
            #expect(jump.left == [1])
            #expect(jump.refreshes == 1)
        }

        @Test func aFasterDisplayTakesTheSameTimeInMoreParts() {
            let glide = Glide(next: 10, refresh: 1.0 / 120, over: WheelGlide.step)
            #expect(glide.wait == 2)
            #expect(glide.left.count == 12)
            #expect(abs(glide.end - glide.start - 13.0 / 120) < 1e-9)
        }
    }
#endif
