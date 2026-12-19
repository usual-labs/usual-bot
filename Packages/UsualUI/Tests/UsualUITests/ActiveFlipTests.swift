#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// ⌘-Tab away and back turns every window inactive and active again. Only what's under the
    /// pointer shows that, so a message's row doesn't run its body: every loaded message in every
    /// kept chat did, before the window's next frame.
    @MainActor struct ActiveFlipTests {
        @Observable final class Look {
            var active = true
        }

        /// Item IDs no other test uses: the count is kept for the whole process.
        private static let ids = 7_100_000..<7_100_006

        private struct Rows: View {
            let look: Look

            var body: some View {
                VStack {
                    ForEach(Array(ActiveFlipTests.ids), id: \.self) { id in
                        MessageRow(
                            item: TranscriptItem(id: id, content: .assistant("Shipped \(id).")), text: "Shipped.",
                            author: "Forge", agentName: "Forge", isMine: id.isMultiple(of: 2)
                        ) {
                            Text(verbatim: "Shipped \(id).")
                        }
                    }
                }
                .environment(\.appearsActive, look.active)
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        private var bodies: Int {
            Self.ids.reduce(0) { $0 + PerfCounts.rowBodiesByItem[$1, default: 0] }
        }

        @Test func aMessagesRowDoesntRunAgainWhenTheWindowTurnsInactiveOrActive() {
            let look = Look()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 500, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: Rows(look: look))
            settle(window)
            let drawn = bodies
            #expect(drawn >= Self.ids.count)

            look.active = false
            settle(window)
            look.active = true
            settle(window)

            #expect(bodies == drawn)
        }
    }
#endif
