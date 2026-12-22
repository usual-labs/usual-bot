#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// The tooltip's own window, laid out off every screen and ordered behind everything.
    @MainActor struct TooltipPanelTests {
        private let more = TooltipContent(text: "More", shortcut: nil, zoom: 1.1)
        private let reply = TooltipContent(text: "Reply to the selected words", shortcut: "⌘L", zoom: 1.1)
        private let anchor = CGRect(x: -19600, y: -19800, width: 30, height: 30)
        /// Set, not the test window's: an off-screen window takes its scale from whatever displays
        /// the Mac has at the moment, and text is a point wider at 1x than at 2x.
        private let scale: CGFloat = 2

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
            panel.show(words, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            defer { panel.hide() }
            return panel.frame
        }

        @Test func aLongTipAfterAShortOneHasItsOwnSize() {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let first = panel.shownHost
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, changed: true, scale: scale)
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
            panel.show(more, at: anchor, clearing: [], over: window, fading: true, scale: scale)
            panel.hide()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: true, scale: scale)
            #expect(panel.frame == alone(reply, over: window))
            panel.hide()
        }

        @Test func settlingSetsAWrongFrameRight() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, scale: scale)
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

        @Test func settlingGrowsATipOnePointTooNarrow() throws {
            // A label measured at another scale than the window it's drawn in came out a point
            // narrow, which settling let stand: "Reply to the selected / words" (December 2026).
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let right = panel.frame
            let host = try #require(panel.shownHost)
            panel.setFrame(
                CGRect(x: right.minX, y: right.minY, width: right.width - 1, height: right.height), display: false)
            #expect(panel.settle(host) != nil)
            #expect(panel.frame.size == right.size)
            // A point wider is left alone: the words fit.
            panel.setFrame(
                CGRect(x: right.minX, y: right.minY, width: right.width + 1, height: right.height), display: false)
            #expect(panel.settle(host) == nil)
            panel.hide()
        }

        @Test(arguments: [1, 2] as [CGFloat])
        func theLabelIsMeasuredAtTheScaleItsDrawnAt(scale: CGFloat) throws {
            // Whatever the window's own scale, measured before showing and again once drawn agree.
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let host = try #require(panel.shownHost)
            #expect(panel.frame.width == TooltipPanel.measure(reply, scale: scale).width + TooltipPanel.inset * 2)
            #expect(panel.settle(host) == nil)
            panel.hide()
        }

        @Test func aLabelIsAPointWiderAtOneX() {
            // Why the scale is set: the same words, a point apart.
            #expect(TooltipPanel.measure(reply, scale: 1).width == TooltipPanel.measure(reply, scale: 2).width + 1)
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
                let oneLine = TooltipPanel.measure(
                    TooltipContent(text: "More", shortcut: nil, zoom: zoom), scale: scale
                ).height
                for (text, shortcut) in Self.labels {
                    let words = TooltipContent(text: text, shortcut: shortcut, zoom: zoom)
                    panel.show(words, at: anchor, clearing: [], over: window, fading: false, scale: scale)
                    let fresh = TooltipPanel.measure(words, scale: scale)
                    let inset = TooltipPanel.inset
                    let room = panel.contentView?.subviews.first?.frame.size ?? .zero
                    #expect(room.width == fresh.width + inset * 2, "\(text) at \(zoom)")
                    #expect(room.height == fresh.height + inset * 2, "\(text) at \(zoom)")
                    let lines = (fresh.height / oneLine).rounded()
                    #expect(lines == (text.count > 40 ? 2 : 1), "\(text) at \(zoom): \(lines) lines")
                    #expect(!panel.frame.intersects(anchor), "\(text) at \(zoom)")
                }
            }
            panel.hide()
        }

        @Test func aWordIsNeverBrokenHoweverLittleRoomItsOffered() {
            // The panel once got 93 pt for "Library ⇧⌘L" at 110%, which needs 101: "Librar / y".
            for zoom in Self.zooms {
                let oneLine = TooltipPanel.measure(
                    TooltipContent(text: "More", shortcut: nil, zoom: zoom), scale: scale
                ).height
                for (text, shortcut) in Self.labels where !text.contains(" ") {
                    let words = TooltipContent(text: text, shortcut: shortcut, zoom: zoom)
                    let needs = TooltipPanel.measure(words, scale: scale)
                    for short in [needs.width - 1, needs.width - 8, needs.width / 2] {
                        let squeezed = TooltipPanel.measure(words, scale: scale, width: short)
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
            panel.show(words, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let host = try #require(panel.shownHost)
            #expect(panel.contentView !== host.view)
            #expect(host.view.superview === panel.contentView)
            let right = panel.frame
            let room = host.view.frame.size
            // The size SwiftUI gave it in the app: settling sets it back, and it stays.
            panel.setFrame(CGRect(x: right.minX, y: right.minY, width: 117, height: 65), display: true)
            #expect(panel.settle(host) == CGSize(width: room.width - 24, height: room.height - 24))
            #expect(panel.frame == right)
            panel.contentView?.layoutSubtreeIfNeeded()
            panel.displayIfNeeded()
            #expect(panel.frame == right)
            #expect(host.view.frame.size == room)
            panel.hide()
        }

        @Test func hidingDropsTheLabelsView() throws {
            let window = window()
            defer { window.orderOut(nil) }
            let panel = panel()
            panel.show(more, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let host = try #require(panel.shownHost)
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, changed: true, scale: scale)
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
            panel.show(reply, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let old = try #require(panel.shownHost)
            panel.show(more, at: anchor, clearing: [], over: window, fading: false, scale: scale)
            let shown = panel.frame
            #expect(panel.settle(old) == nil)
            #expect(panel.frame == shown)
            let current = try #require(panel.shownHost)
            panel.hide()
            #expect(panel.settle(current) == nil)
        }
    }
#endif
