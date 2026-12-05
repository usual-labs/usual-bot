#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    @MainActor struct ConversationPointerTests {
        /// A message's region and what it heard, in order. The region is kept here, as a
        /// message's view keeps its own: the conversation doesn't.
        @MainActor private final class Heard {
            var changes: [Bool] = []
            private(set) lazy var region: PointerRegion = {
                let region = PointerRegion()
                region.changed = { [unowned self] in changes.append($0) }
                return region
            }()
        }

        /// Regions are told a turn of the run loop after they're laid out.
        private func settled() async {
            await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } }
        }

        @Test func theMessageUnderThePointerHearsItComeAndGo() async {
            let pointer = ConversationPointer()
            let first = Heard(), second = Heard()
            pointer.placed(first.region, at: CGRect(x: 0, y: 0, width: 400, height: 50))
            pointer.placed(second.region, at: CGRect(x: 0, y: 62, width: 400, height: 80))
            await settled()
            pointer.location = CGPoint(x: 20, y: 20)
            #expect(first.changes == [true])
            #expect(second.changes.isEmpty)
            // Over the gap between them, then onto the second.
            pointer.location = CGPoint(x: 20, y: 55)
            pointer.location = CGPoint(x: 20, y: 70)
            #expect(first.changes == [true, false])
            #expect(second.changes == [true])
        }

        @Test func aScrollLeavesThePointerWhereItWasUntilItEnds() async {
            let pointer = ConversationPointer()
            let first = Heard(), second = Heard()
            pointer.placed(first.region, at: CGRect(x: 0, y: 0, width: 400, height: 50))
            pointer.placed(second.region, at: CGRect(x: 0, y: 62, width: 400, height: 80))
            pointer.location = CGPoint(x: 20, y: 20)
            await settled()
            pointer.holds = true
            // Earlier messages came in above, and the second message is where the first was.
            pointer.placed(second.region, at: CGRect(x: 0, y: 0, width: 400, height: 80))
            await settled()
            #expect(first.changes == [true])
            #expect(second.changes.isEmpty)
            // The scroll ended with the pointer over the second message.
            pointer.holds = false
            pointer.location = CGPoint(x: 20, y: 70)
            #expect(second.changes == [true])
        }

        @Test func aMessageThatMovesUnderAStillPointerHearsOfIt() async {
            let pointer = ConversationPointer()
            let heard = Heard()
            pointer.location = CGPoint(x: 20, y: 120)
            pointer.placed(heard.region, at: CGRect(x: 0, y: 0, width: 400, height: 50))
            await settled()
            #expect(heard.changes.isEmpty)
            // A reply above it grew, and pushed it under the pointer. Not told during the layout
            // that says so, when SwiftUI's state can't change.
            pointer.placed(heard.region, at: CGRect(x: 0, y: 100, width: 400, height: 50))
            #expect(heard.changes.isEmpty)
            await settled()
            #expect(heard.changes == [true])
        }

        @Test func aMessageThatGoesAwayHearsNothingMore() async {
            let pointer = ConversationPointer()
            let heard = Heard()
            pointer.placed(heard.region, at: CGRect(x: 0, y: 0, width: 400, height: 50))
            pointer.location = CGPoint(x: 20, y: 20)
            await settled()
            pointer.removed(heard.region)
            pointer.location = CGPoint(x: 20, y: 300)
            pointer.location = CGPoint(x: 20, y: 20)
            #expect(heard.changes == [true])
        }
    }
#endif
