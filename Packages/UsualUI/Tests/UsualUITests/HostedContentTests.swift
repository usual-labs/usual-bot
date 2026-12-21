#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The ⌥Space panel and push-to-talk's pill hold their SwiftUI this way. No window is ever
    /// ordered in.
    @MainActor struct HostedContentTests {
        private func panel() -> NSPanel {
            NSPanel(
                contentRect: NSRect(x: -20000, y: -20000, width: 10, height: 10),
                styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: true)
        }

        @Test func theHostingViewIsNeverTheContentView() throws {
            let panel = panel()
            let host = NSHostingController(rootView: Text("Hello"))
            host.sizingOptions = []
            panel.holdHostingView(host.view, size: NSSize(width: 480, height: 120))
            let content = try #require(panel.contentView)
            #expect(!(content is NSHostingView<Text>))
            #expect(String(describing: type(of: content)) == "NSView")
            #expect(host.view.superview === content)
            #expect(content.frame.size == NSSize(width: 480, height: 120))
            #expect(host.view.frame == content.bounds)

            panel.setHostedFrame(NSRect(x: -20000, y: -20000, width: 720, height: 680))
            #expect(content.frame.size == NSSize(width: 720, height: 680))
            #expect(host.view.frame == content.bounds)
            // Autoresizing alone keeps it there too.
            panel.setContentSize(NSSize(width: 600, height: 500))
            #expect(host.view.frame == content.bounds)
        }

        /// The runs a test turns by hand, in place of the run loop's.
        @MainActor private final class Turns {
            var queued: [@MainActor () -> Void] = []
            func run() {
                let now = queued
                queued = []
                for work in now { work() }
            }
        }

        /// A card that can be as large as there's room for, at least `width` by `height`.
        private func card(_ width: CGFloat, _ height: CGFloat) -> ContentExtent {
            ContentExtent(
                min: CGSize(width: width, height: height),
                max: CGSize(width: CGFloat.infinity, height: CGFloat.infinity))
        }

        @Test func anExtentIsAppliedOnTheNextTurnOnce() {
            let turns = Turns()
            let fit = WindowFit { turns.queued.append($0) }
            var applied: [ContentExtent] = []
            fit.apply = { applied.append($0) }

            fit.report(card(592, 774.4))
            fit.report(card(592, 774.4))
            // Nothing during the report itself.
            #expect(applied.isEmpty)
            #expect(turns.queued.count == 1)
            turns.run()
            #expect(applied == [card(592, 775)])

            // The extent it has: nothing to do, nothing scheduled.
            fit.report(card(592, 775))
            #expect(turns.queued.isEmpty)

            // A new one, then back before the turn: nothing changes.
            fit.report(card(592, 900))
            fit.report(card(592, 775))
            turns.run()
            #expect(applied.count == 1)

            fit.report(card(784, 879))
            fit.report(card(784, 880))
            #expect(turns.queued.count == 1)
            turns.run()
            #expect(applied == [card(592, 775), card(784, 880)])
        }

        @Test func flushingAppliesNowAndTheTurnFindsNothing() {
            let turns = Turns()
            let fit = WindowFit { turns.queued.append($0) }
            var applied: [ContentExtent] = []
            fit.apply = { applied.append($0) }
            let pill = ContentExtent(min: CGSize(width: 420, height: 93), max: CGSize(width: 420, height: 93))
            fit.report(pill)
            fit.flush()
            #expect(applied == [pill])
            turns.run()
            #expect(applied.count == 1)
            // Opening again applies what it has, once.
            fit.fitNow()
            turns.run()
            #expect(applied == [pill, pill])
        }

        /// What AppKit made of SwiftUI's least and most: the panel's own size, kept within them.
        @Test func clampingKeepsASizeWithinTheExtent() {
            #expect(card(592, 775).clamp(CGSize(width: 720, height: 680)) == CGSize(width: 720, height: 775))
            #expect(card(784, 879).clamp(CGSize(width: 720, height: 680)) == CGSize(width: 784, height: 879))
            let pill = ContentExtent(min: CGSize(width: 420, height: 93), max: CGSize(width: 420, height: 93))
            #expect(pill.clamp(CGSize(width: 480, height: 120)) == CGSize(width: 420, height: 93))
        }

        /// Laid out before it's ordered in, the content says what it allows; it still fills the
        /// window, as it did as the content view.
        @Test func contentReportsItsExtentWhenLaidOut() throws {
            let panel = panel()
            let fit = WindowFit { _ in }
            let host = NSHostingController(
                rootView: FitsWindow(
                    Color.clear.frame(width: 420, height: 93).frame(maxWidth: .infinity, alignment: .top),
                    fit: fit))
            host.sizingOptions = []
            panel.holdHostingView(host.view, size: NSSize(width: 480, height: 120))
            panel.contentView?.layoutSubtreeIfNeeded()
            fit.flush()
            #expect(fit.extent?.min == CGSize(width: 420, height: 93))
            #expect(fit.extent?.max.width == .infinity)
            #expect(fit.extent?.max.height == 93)
        }
    }
#endif
