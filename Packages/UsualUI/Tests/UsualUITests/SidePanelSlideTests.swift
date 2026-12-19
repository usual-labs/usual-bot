#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The Mac's side panel: the chat beside it slides as one picture, the chats kept out of sight
    /// keep their width until the slide is over, and the conversation stays as wide as the chat.
    @MainActor struct SidePanelSlideTests {
        @Test func theChatStartsWhereItWasAndEndsInPlace() {
            let opening = { PanelSlide(progress: $0, opening: true, distance: 195).offset }
            let closing = { PanelSlide(progress: $0, opening: false, distance: 195).offset }
            #expect(opening(0) == 195)
            #expect(opening(1) == 0)
            #expect(closing(1) == -195)
            #expect(closing(0) == 0)
            // Turned back halfway, the chat is where it was: its width moved the column as far
            // the other way.
            #expect(opening(0.5) - closing(0.5) == 195)
        }

        @Test func aWideChatsColumnMovesHalfThePanel() {
            #expect(SidePanelMotion.columnShift(whole: 1520, panel: 390, column: 960) == 195)
        }

        @Test func aChatNarrowerThanTheColumnDoesntMove() {
            #expect(SidePanelMotion.columnShift(whole: 750, panel: 390, column: 960) == 0)
        }

        @Test func aColumnThatNarrowsMovesOnlyUntilItFills() {
            // 1200 wide: the column starts 120 in; 810 wide, it fills the chat inside its margins.
            #expect(SidePanelMotion.columnShift(whole: 1200, panel: 390, column: 960) == 120 - ThreadPane.contentMargin)
        }

        @Test func aHiddenChatKeepsItsWidthUntilReleased() {
            let held = Widths()
            let pane = HoldingPane(widths: held)
            pane.hold = PanelHold(width: 500, released: 0)
            let host = Host(pane)
            #expect(held.shown == 300)
            #expect(held.hidden == [500, 500])
            #expect(held.pane == 300)

            pane.hold = PanelHold(width: 500, released: 1)
            host.settle()
            #expect(held.hidden == [300, 500])

            pane.hold = nil
            host.settle()
            #expect(held.hidden == [300, 300])
        }

        @Test func aRowWiderThanTheConversationLeavesItsColumnWhereItIs() {
            let widths = Widths()
            let host = Host(
                WholePixelStack(spacing: 0, scale: 2) {
                    Color.clear.frame(width: 100, height: 10)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named("column")).minX
                        } action: {
                            widths.shown = $0
                        }
                    Color.clear.frame(width: 450, height: 10)
                }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { widths.pane = $0 }
                .frame(width: 300)
                .coordinateSpace(.named("column")))
            _ = host
            #expect(widths.pane == 300)
            #expect(widths.shown == 0)
        }

        @Test func theNamePillsStripNeverDragsTheWindow() {
            let view = KeepsWindowStillView(frame: NSRect(x: 0, y: 0, width: 100, height: 30))
            #expect(!view.mouseDownCanMoveWindow)
            // The click itself goes on to SwiftUI's button over it.
            #expect(view.hitTest(NSPoint(x: 50, y: 15)) == nil)
        }

        // MARK: - Hosting

        @MainActor final class Widths {
            var shown: CGFloat = -1
            var hidden: [CGFloat] = [-1, -1]
            var pane: CGFloat = -1
        }

        @MainActor @Observable final class HoldingPane {
            var hold: PanelHold?
            @ObservationIgnored let widths: Widths

            init(widths: Widths) { self.widths = widths }
        }

        /// A pane 300 wide with one chat on screen and two kept out of sight.
        struct Pane: View {
            let pane: HoldingPane

            var body: some View {
                ZStack {
                    HeldWidth(order: nil) { measured { pane.widths.shown = $0 } }
                    ForEach(0..<2, id: \.self) { index in
                        HeldWidth(order: index) { measured { pane.widths.hidden[index] = $0 } }
                    }
                }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { pane.widths.pane = $0 }
                .environment(\.panelHold, pane.hold)
                .frame(width: 300, height: 200)
            }

            private func measured(_ width: @escaping (CGFloat) -> Void) -> some View {
                Color.clear.onGeometryChange(for: CGFloat.self, of: \.size.width) { width($0) }
            }
        }

        /// A window off screen, laid out until it settles.
        @MainActor final class Host {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)

            init(_ pane: HoldingPane) {
                window.isReleasedWhenClosed = false
                window.contentView = NSHostingView(rootView: Pane(pane: pane))
                settle()
            }

            init(_ view: some View) {
                window.isReleasedWhenClosed = false
                window.contentView = NSHostingView(rootView: view)
                settle()
            }

            func settle() {
                for _ in 0..<6 {
                    window.contentView?.layoutSubtreeIfNeeded()
                    RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                }
            }
        }
    }
#endif
