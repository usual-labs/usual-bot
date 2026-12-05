#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    @MainActor struct ConversationInSightTests {
        /// A widget's region and what it heard, in order. The region is kept here, as a view
        /// keeps its own: the conversation doesn't.
        @MainActor private final class Heard {
            var changes: [Bool] = []
            private(set) lazy var region: SightRegion = {
                let region = SightRegion()
                region.changed = { [unowned self] in changes.append($0) }
                return region
            }()
        }

        /// Regions are told a turn of the run loop after the scroll view moves or they're laid out.
        private func settled() async {
            await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } }
        }

        private func screen(at offset: CGFloat) -> CGRect {
            CGRect(x: 0, y: offset, width: 800, height: 600)
        }

        @Test func aWidgetHearsWhenItScrollsIntoSightAndOut() async {
            let conversation = ConversationInSight()
            let widget = Heard()
            conversation.shown = screen(at: 3000)
            conversation.placed(widget.region, at: CGRect(x: 40, y: 2000, width: 500, height: 220))
            await settled()
            // Built above what's shown: it isn't in sight, which is how a view starts out.
            #expect(widget.changes.isEmpty)
            // Its last points come up from under the top edge.
            conversation.shown = screen(at: 2210)
            await settled()
            #expect(widget.changes == [true])
            conversation.shown = screen(at: 1700)
            await settled()
            #expect(widget.changes == [true])
            // Out past the bottom edge.
            conversation.shown = screen(at: 1300)
            await settled()
            #expect(widget.changes == [true, false])
        }

        @Test func aWidgetLaidOutInSightHearsOfItOnceTheLayoutIsOver() async {
            let conversation = ConversationInSight()
            let widget = Heard()
            conversation.shown = screen(at: 0)
            conversation.placed(widget.region, at: CGRect(x: 40, y: 100, width: 500, height: 220))
            // Not during the layout that says so, when SwiftUI's state can't change.
            #expect(widget.changes.isEmpty)
            await settled()
            #expect(widget.changes == [true])
            // A reply above it grew and pushed it out of sight.
            conversation.placed(widget.region, at: CGRect(x: 40, y: 900, width: 500, height: 220))
            await settled()
            #expect(widget.changes == [true, false])
        }

        @Test func nothingIsInSightBeforeTheScrollViewSaysWhatItShows() async {
            let conversation = ConversationInSight()
            let widget = Heard()
            conversation.placed(widget.region, at: CGRect(x: 40, y: 100, width: 500, height: 220))
            await settled()
            #expect(widget.changes.isEmpty)
            conversation.shown = screen(at: 0)
            await settled()
            #expect(widget.changes == [true])
        }

        @Test func aWidgetNotLaidOutYetIsNotInSight() async {
            let conversation = ConversationInSight()
            let widget = Heard()
            conversation.shown = screen(at: 0)
            conversation.placed(widget.region, at: CGRect(x: 40, y: 100, width: 500, height: 0))
            await settled()
            #expect(widget.changes.isEmpty)
        }

        @Test func aWidgetThatGoesAwayHearsNothingMoreUntilItIsBack() async {
            let conversation = ConversationInSight()
            let widget = Heard()
            conversation.shown = screen(at: 0)
            conversation.placed(widget.region, at: CGRect(x: 40, y: 100, width: 500, height: 220))
            await settled()
            conversation.removed(widget.region)
            conversation.shown = screen(at: 5000)
            await settled()
            conversation.shown = screen(at: 0)
            await settled()
            #expect(widget.changes == [true])
            // Back where it was, in sight: its view starts out again as not in sight.
            conversation.placed(widget.region, at: CGRect(x: 40, y: 100, width: 500, height: 220))
            await settled()
            #expect(widget.changes == [true, true])
        }
    }
#endif
