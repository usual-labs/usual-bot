#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// The tooltip's own window, laid out off every screen and ordered behind everything.
    @MainActor struct TooltipPanelTests {
        private let more = TooltipContent(text: "More", shortcut: nil, zoom: 1.1)
        private let reply = TooltipContent(text: "Reply to the selected words", shortcut: "⌘L", zoom: 1.1)
        private let anchor = CGRect(x: -19600, y: -19800, width: 30, height: 30)

        private func window() -> NSWindow {
            let window = NSWindow(
                contentRect: CGRect(x: -20000, y: -20000, width: 800, height: 600), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.alphaValue = 0
            window.orderBack(nil)
            return window
        }

        private func panel() -> TooltipPanel {
            let panel = TooltipPanel()
            panel.ordersFront = false
            return panel
        }

        /// The frame `words` gets in a panel that has shown nothing else.
        private func alone(_ words: TooltipContent, over window: NSWindow) -> CGRect {
            let panel = panel()
            panel.show(words, at: anchor, clearing: nil, over: window, fading: false)
            defer { panel.hide() }
            return panel.frame
        }

        @Test func aLongTipAfterAShortOneHasItsOwnSize() {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: nil, over: window, fading: false)
            let first = panel.shownHost
            panel.show(reply, at: anchor, clearing: nil, over: window, fading: false, changed: true)
            #expect(panel.frame == alone(reply, over: window))
            // One line: as tall as the short one.
            #expect(panel.frame.height == alone(more, over: window).height)
            #expect(panel.shownHost !== first)
            panel.hide()
        }

        @Test func aLongTipAfterHidingAShortOneHasItsOwnSize() {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: nil, over: window, fading: true)
            panel.hide()
            panel.show(reply, at: anchor, clearing: nil, over: window, fading: true)
            #expect(panel.frame == alone(reply, over: window))
            panel.hide()
        }

        @Test func settlingSetsAWrongFrameRight() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: nil, over: window, fading: false)
            let right = panel.frame
            let host = try #require(panel.shownHost)
            // Right already: nothing to do.
            #expect(panel.settle(host) == nil)
            // The size of a short tip, as the screenshots showed.
            panel.setFrame(CGRect(x: right.minX, y: right.minY, width: 105, height: right.height), display: false)
            #expect(panel.settle(host) != nil)
            #expect(panel.frame == right)
            panel.hide()
        }

        @Test func settlingLeavesAReplacedOrHiddenTipAlone() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: nil, over: window, fading: false)
            let old = try #require(panel.shownHost)
            panel.show(more, at: anchor, clearing: nil, over: window, fading: false)
            let shown = panel.frame
            #expect(panel.settle(old) == nil)
            #expect(panel.frame == shown)
            let current = try #require(panel.shownHost)
            panel.hide()
            #expect(panel.settle(current) == nil)
        }
    }
#endif
