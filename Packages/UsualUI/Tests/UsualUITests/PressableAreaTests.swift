#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A button's whole drawn shape takes the click, not only its glyph: the frame and the shape
    /// sit inside its label, where the button (and its pointing hand, set on the same view by
    /// `.clickable`) can see them. Real AppKit clicks in an offscreen window, each one counted.
    ///
    /// The pointer's shape can't be read here; it covers what the button covers, so a click that
    /// lands is the closest check. Checked by hand over the running app.
    ///
    /// A button's action runs while AppKit handles the mouse-up, before `sendEvent` returns (seen
    /// for every click here), so each click is checked straight after it, with no wait. Costs a
    /// small offscreen window per control.
    @MainActor @Suite(.serialized)
    struct PressableAreaTests {
        /// Where the control sits in the window, from its top left.
        private static let inset: CGFloat = 20

        @MainActor private final class Presses {
            var count = 0
        }

        private func host(_ view: some View, width: CGFloat, height: CGFloat) -> (NSWindow, NSView) {
            let size = NSSize(width: width + 2 * Self.inset, height: height + 2 * Self.inset)
            let window = NSWindow(
                contentRect: NSRect(origin: NSPoint(x: -10_000, y: -10_000), size: size),
                styleMask: [.borderless], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: view.frame(width: width, height: height).padding(Self.inset)
                    .frame(width: size.width, height: size.height, alignment: .topLeading))
            host.frame = NSRect(origin: .zero, size: size)
            window.contentView = host
            window.orderFrontRegardless()
            host.layoutSubtreeIfNeeded()
            return (window, host)
        }

        /// A click at `point`, from the control's top left.
        private func click(_ point: CGPoint, in window: NSWindow, host: NSView) {
            let inWindow = host.convert(CGPoint(x: point.x + Self.inset, y: point.y + Self.inset), to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(
                    with: type, location: inWindow, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                window.sendEvent(event)
            }
        }

        /// Points inside a circle of `side`, near its edge all round: none on the glyph.
        private static func round(_ side: CGFloat) -> [CGPoint] {
            let c = side / 2
            let r = c - 3
            let d = r * 0.7
            return [
                // The glyph itself, which took clicks before too: proves the clicks arrive.
                CGPoint(x: c, y: c),
                CGPoint(x: c - r, y: c), CGPoint(x: c + r, y: c), CGPoint(x: c, y: c - r), CGPoint(x: c, y: c + r),
                CGPoint(x: c - d, y: c - d), CGPoint(x: c + d, y: c - d), CGPoint(x: c - d, y: c + d),
                CGPoint(x: c + d, y: c + d),
            ]
        }

        /// Each point acts once, and only once.
        private func expectEachActsOnce(
            _ points: [CGPoint], presses: Presses, window: NSWindow, host: NSView,
            sourceLocation: SourceLocation = #_sourceLocation
        ) {
            for point in points {
                let before = presses.count
                click(point, in: window, host: host)
                #expect(
                    presses.count == before + 1, "a click at \(point) on \(Self.machine)", sourceLocation: sourceLocation)
            }
        }

        /// What a miss may depend on, for the failure to say: the OS and the display settings
        /// that change how glass draws (CI's runner differs from a developer's Mac).
        private static var machine: String {
            let workspace = NSWorkspace.shared
            return "macOS \(ProcessInfo.processInfo.operatingSystemVersionString), "
                + "reduce transparency \(workspace.accessibilityDisplayShouldReduceTransparency), "
                + "increase contrast \(workspace.accessibilityDisplayShouldIncreaseContrast), "
                + "reduce motion \(workspace.accessibilityDisplayShouldReduceMotion), "
                + "scale \(NSScreen.main?.backingScaleFactor ?? 0)"
        }

        /// A click at `point` does nothing.
        private func expectNothing(
            at point: CGPoint, presses: Presses, window: NSWindow, host: NSView,
            sourceLocation: SourceLocation = #_sourceLocation
        ) {
            let before = presses.count
            click(point, in: window, host: host)
            #expect(presses.count == before, "a click at \(point)", sourceLocation: sourceLocation)
        }

        /// The tooltips' views under `view`, by their class: one per control that has a tooltip.
        private static func tooltipAnchors(in view: NSView) -> Int {
            (String(describing: type(of: view)) == "TooltipAnchorView" ? 1 : 0)
                + view.subviews.reduce(0) { $0 + tooltipAnchors(in: $1) }
        }

        @Test func theRoundButtonTakesAClickAnywhereInItsCircleAndOnItsCount() {
            let side = ThreadPane.barItemHeight
            for count in [0, 1, 12, 120] {
                let presses = Presses()
                // As the footer has them: the button in the glass container, the count over it.
                let (window, host) = host(
                    GlassEffectContainer {
                        NeedsYouButton(count: count, isOpen: false) { presses.count += 1 }
                    }
                    .needsYouCount(count),
                    width: side, height: side)
                defer { window.close() }
                var points = Self.round(side)
                // On the count, outside the circle: inside the button's frame, then the 2 pt it
                // overhangs the frame to the right.
                if count > 0 { points += [CGPoint(x: side - 2, y: 3), CGPoint(x: side + 1, y: 5.5)] }
                expectEachActsOnce(points, presses: presses, window: window, host: host)
                // Outside both, at the circle's other corners and past it to the right: nothing.
                for point in [CGPoint(x: 1, y: side - 1), CGPoint(x: 1, y: 1), CGPoint(x: side + 1, y: side - 6)] {
                    expectNothing(at: point, presses: presses, window: window, host: host)
                }
                // One control: the button's tooltip, none of the count's own.
                #expect(Self.tooltipAnchors(in: host) == 1, "count \(count)")
            }
        }

        @Test func theCapsuleTakesAClickAnywhereInItsPill() {
            let model = AppModel.demo()
            let presses = Presses()
            let width: CGFloat = 200
            let height = ThreadPane.barItemHeight
            let (window, host) = host(
                GatewayStatusButton(
                    model: model, gateway: try! GatewayAddress(parsing: "https://hermes.example.com"), isOpen: false
                ) { presses.count += 1 },
                width: width, height: height)
            defer { window.close() }
            let mid = height / 2
            let points = [
                CGPoint(x: 4, y: mid), CGPoint(x: width - 4, y: mid), CGPoint(x: width / 2, y: 2),
                CGPoint(x: width / 2, y: height - 2), CGPoint(x: 10, y: 6), CGPoint(x: width - 10, y: height - 6),
            ]
            expectEachActsOnce(points, presses: presses, window: window, host: host)
        }

        @Test func theRailsSidebarButtonTakesAClickAnywhereInItsCircle() {
            let side = ThreadPane.barItemHeight
            let presses = Presses()
            let (window, host) = host(
                FooterCircleButton(title: "Expand Sidebar", systemImage: "sidebar.left") { presses.count += 1 },
                width: side, height: side)
            defer { window.close() }
            expectEachActsOnce(Self.round(side), presses: presses, window: window, host: host)
        }

        @Test func anIconButtonTakesAClickAnywhereInItsSquare() {
            for side: CGFloat in [28, 32] {
                let presses = Presses()
                let (window, host) = host(
                    IconButton(title: "Close", systemImage: "xmark", side: side) { presses.count += 1 },
                    width: side, height: side)
                defer { window.close() }
                let points = [
                    CGPoint(x: side / 2, y: side / 2), CGPoint(x: 2, y: 2), CGPoint(x: side - 2, y: 2),
                    CGPoint(x: 2, y: side - 2), CGPoint(x: side - 2, y: side - 2),
                ]
                expectEachActsOnce(points, presses: presses, window: window, host: host)
            }
        }
    }
#endif
