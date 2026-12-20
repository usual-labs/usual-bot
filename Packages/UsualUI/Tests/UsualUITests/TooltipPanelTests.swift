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
            panel.show(words, at: anchor, clearing: [], over: window, fading: false)
            defer { panel.hide() }
            return panel.frame
        }

        @Test func aLongTipAfterAShortOneHasItsOwnSize() {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: [], over: window, fading: false)
            let first = panel.shownHost
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, changed: true)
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
            panel.show(more, at: anchor, clearing: [], over: window, fading: true)
            panel.hide()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: true)
            #expect(panel.frame == alone(reply, over: window))
            panel.hide()
        }

        @Test func settlingSetsAWrongFrameRight() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false)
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

        /// Real labels, and one that needs two lines.
        private static let labels: [(String, String?)] = [
            ("Library", "⇧⌘L"), ("Plugins", nil), ("Attach", nil), ("Queue", "⌥↩"), ("Send", "↩"),
            ("Settings", "⌘,"), ("Every Bot's routines, with when each runs next and what it last did", nil),
        ]
        /// Every zoom step the View menu offers.
        private static let zooms = Zoom.levels.map { Zoom.factor($0) }

        @Test func everyLabelGetsTheSizeItNeedsAtEveryZoom() {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            for zoom in Self.zooms {
                let oneLine = TooltipPanel.measure(TooltipContent(text: "More", shortcut: nil, zoom: zoom)).height
                for (text, shortcut) in Self.labels {
                    let words = TooltipContent(text: text, shortcut: shortcut, zoom: zoom)
                    panel.show(words, at: anchor, clearing: [], over: window, fading: false)
                    let fresh = TooltipPanel.measure(words)
                    let inset = TooltipPanel.inset
                    #expect(panel.frame.width == fresh.width + inset * 2, "\(text) at \(zoom)")
                    #expect(panel.frame.height == fresh.height + inset * 2, "\(text) at \(zoom)")
                    let lines = (fresh.height / oneLine).rounded()
                    #expect(lines == (text.count > 40 ? 2 : 1), "\(text) at \(zoom): \(lines) lines")
                    #expect(panel.contentView?.subviews.first?.frame.size == panel.frame.size)
                }
            }
            panel.hide()
        }

        @Test func aWordIsNeverBrokenHoweverLittleRoomItsOffered() {
            // The panel once got 93 pt for "Library ⇧⌘L" at 110%, which needs 101: "Librar / y".
            for zoom in Self.zooms {
                let oneLine = TooltipPanel.measure(TooltipContent(text: "More", shortcut: nil, zoom: zoom)).height
                for (text, shortcut) in Self.labels where !text.contains(" ") {
                    let words = TooltipContent(text: text, shortcut: shortcut, zoom: zoom)
                    let needs = TooltipPanel.measure(words)
                    for short in [needs.width - 1, needs.width - 8, needs.width / 2] {
                        let squeezed = TooltipPanel.measure(words, width: short)
                        #expect(squeezed.height == oneLine, "\(text) at \(zoom) in \(short)")
                        #expect(squeezed.width >= needs.width - 1, "\(text) at \(zoom) in \(short)")
                    }
                }
            }
        }

        @Test func theFrameIsThePanelsOwn() throws {
            // SwiftUI sizes a window whose content view is its hosting view, and in the app it
            // undid `place` twice a hover. The label's view sits inside a plain one instead.
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            let words = TooltipContent(text: "Library", shortcut: "⇧⌘L", zoom: 1.1)
            panel.show(words, at: anchor, clearing: [], over: window, fading: false)
            let host = try #require(panel.shownHost)
            #expect(panel.contentView !== host.view)
            #expect(host.view.superview === panel.contentView)
            let right = panel.frame
            // The size SwiftUI gave it in the app: settling sets it back, and it stays.
            panel.setFrame(CGRect(x: right.minX, y: right.minY, width: 117, height: 65), display: true)
            #expect(panel.settle(host) == CGSize(width: right.width - 24, height: right.height - 24))
            #expect(panel.frame == right)
            panel.contentView?.layoutSubtreeIfNeeded()
            panel.displayIfNeeded()
            #expect(panel.frame == right)
            #expect(host.view.frame.size == right.size)
            panel.hide()
        }

        @Test func hidingDropsTheLabelsView() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: [], over: window, fading: false)
            let host = try #require(panel.shownHost)
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, changed: true)
            #expect(host.view.superview == nil)
            let current = try #require(panel.shownHost)
            panel.hide()
            #expect(current.view.superview == nil)
            #expect(panel.contentView?.subviews.isEmpty == true)
        }

        @Test func settlingLeavesAReplacedOrHiddenTipAlone() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false)
            let old = try #require(panel.shownHost)
            panel.show(more, at: anchor, clearing: [], over: window, fading: false)
            let shown = panel.frame
            #expect(panel.settle(old) == nil)
            #expect(panel.frame == shown)
            let current = try #require(panel.shownHost)
            panel.hide()
            #expect(panel.settle(current) == nil)
        }
    }
#endif
