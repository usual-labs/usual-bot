#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Routines window's picture viewer, at the window's narrowest and after the window closes.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct PictureViewerWindowTests {
        @Test func aNarrowRoutinesViewerKeepsItsButtonsAndNameInside() async throws {
            let window = try await openRoutinesChart(width: 1100)
            defer { close(window) }
            window.setContentSize(NSSize(width: 520, height: 640))
            try await expectBarInside(window)
        }

        @Test func aNarrowMainWindowViewerKeepsItsButtonsAndNameInside() async throws {
            let suite = "UsualUITests.PictureViewerWindow.\(UUID().uuidString)"
            let defaults = UserDefaults(suiteName: suite)!
            defaults.set("ops", forKey: AppModel.selectedContactKey)
            defer { defaults.removePersistentDomain(forName: suite) }
            let window = show(
                RootView(model: AppModel.demo(), presenter: NoSignIn()).defaultAppStorage(defaults),
                width: 1024, height: 622)
            // CI's screen is 1024 × 768, and its window comes out this size whatever is asked for:
            // the same here, so the chat shows as much of itself in both.
            window.setFrame(NSRect(x: 0, y: 63, width: 1024, height: 674), display: true)
            defer { close(window) }
            let chart = try await scrollUpToChart(in: window)
            let atClick = layout(of: window, clicking: chart)
            print("PictureViewerWindowTests at the click: \(atClick)")
            click(chart, in: window)
            try await poll(
                "the picture to open", seen: { "at the click: \(atClick)\nnow: \(layout(of: window, clicking: chart))" }
            ) {
                window.contentView?.layoutSubtreeIfNeeded()
                return nameFrame(in: window) != nil
            }
            window.setContentSize(NSSize(width: 520, height: 640))
            try await expectBarInside(window)
        }

        /// The chart sits above the newest messages. Turns a wheel up, a few steps each and a pause
        /// after, as a hand does (`FarJumpTests`), until its middle shows in the chat, for at most
        /// `turns` turns: a miss fails then, saying what was on screen. A move of the clip view
        /// isn't by hand, so a chat that opened following its end puts it straight back, and the
        /// wait for the chart ran into the suite's time limit (known issues).
        ///
        /// "Shows" is between the bars over the chat's top and bottom (its insets), not the window's
        /// edges: on CI's 768 pt screen the bottom bars take 359 pt and the chat shows 203, and a
        /// click on the chart's middle, 80 pt above the window's bottom, went to the bars.
        private func scrollUpToChart(in window: NSWindow, turns: Int = 60) async throws -> NSView {
            func placed() -> NSView? {
                window.contentView?.layoutSubtreeIfNeeded()
                guard let chart = chartButton(in: window), let scroll = transcript(in: window) else { return nil }
                let middle = chart.convert(CGPoint(x: chart.bounds.midX, y: chart.bounds.midY), to: nil)
                let clip = scroll.contentView.convert(scroll.contentView.bounds, to: nil)
                let insets = scroll.contentInsets
                let shown = CGRect(
                    x: clip.minX, y: clip.minY + insets.bottom, width: clip.width,
                    height: clip.height - insets.top - insets.bottom)
                return shown.insetBy(dx: 0, dy: 20).contains(middle) ? chart : nil
            }
            for _ in 0..<turns {
                if let chart = placed() { return chart }
                if let scroll = transcript(in: window) {
                    // A step at a time, each checked: a turn moves 240 pt, more than the chat shows.
                    scroll.startLiveScroll()
                    for _ in 0..<4 where placed() == nil {
                        scroll.scroll(toOffset: max(0, scroll.viewport.offset - 60))
                        await pass(0.016, in: window)
                    }
                    scroll.endLiveScroll()
                }
                await pass(0.1, in: window)
            }
            if let chart = placed() { return chart }
            let seen = chartButton(in: window).map { "\($0.convert($0.bounds, to: nil).integral)" } ?? "none built"
            let at = transcript(in: window).map { "\($0.viewport)" } ?? "no transcript"
            Issue.record("The chart didn't come into sight after \(turns) turns up: chart \(seen), \(at)")
            throw CancellationError()
        }

        /// Diagnostic for CI (removed before the final head): the window, what's under the click,
        /// and every view the chart search could take.
        private func layout(of window: NSWindow, clicking chart: NSView) -> String {
            window.contentView?.layoutSubtreeIfNeeded()
            let point = chart.convert(CGPoint(x: chart.bounds.midX, y: chart.bounds.midY), to: nil)
            var chain: [String] = []
            var hit = window.contentView?.hitTest(window.contentView?.convert(point, from: nil) ?? .zero)
            while let view = hit, chain.count < 12 {
                chain.append("\(type(of: view))\(view.convert(view.bounds, to: nil).integral)")
                hit = view.superview
            }
            var rings: [String] = []
            func collect(_ view: NSView) {
                if String(describing: type(of: view)).contains("FocusRingView"), view.bounds.width > 200,
                    view.bounds.height > 100
                {
                    let frame = view.convert(view.bounds, to: nil).integral
                    rings.append("\(frame) hidden=\(view.isHiddenOrHasHiddenAncestor)")
                }
                view.subviews.forEach(collect)
            }
            if let content = window.contentView { collect(content) }
            let screen = window.screen.map { "\($0.frame) visible \($0.visibleFrame) scale \($0.backingScaleFactor)" }
            return """
                window \(window.frame) content \(window.contentView?.bounds ?? .zero) key=\(window.isKeyWindow) \
                main=\(window.isMainWindow) visible=\(window.isVisible) screen \(screen ?? "none") \
                app active=\(NSApp.isActive) windows=\(NSApp.windows.filter(\.isVisible).count) \
                sheets=\(window.sheets.count) attached=\(window.attachedSheet != nil); \
                click \(point); chart \(chart.convert(chart.bounds, to: nil).integral) \
                in window=\(chart.window === window); \
                hit \(chain.joined(separator: " < ")); rings \(rings); \
                transcript \(transcript(in: window).map { "\($0.viewport) insets \($0.contentInsets)" } ?? "none"); \
                Close=\(labelled("Close", in: window) != nil) Inbox=\(labelled(containing: "Ops", in: window) != nil)
                """
        }

        private func transcript(in window: NSWindow) -> TranscriptScrollView? {
            guard let content = window.contentView else { return nil }
            return firstView(in: content) { $0 is TranscriptScrollView && !$0.isHiddenOrHasHiddenAncestor }
                as? TranscriptScrollView
        }

        /// Time passing at a hand's pace, with the window laid out and the main queue running.
        private func pass(_ seconds: Double, in window: NSWindow) async {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the time between a hand's wheel steps is what's being modelled.
                try? await Task.sleep(for: .milliseconds(5))
            }
        }

        @Test func closingTheRoutinesWindowClosesItsPicture() async throws {
            let window = try await openRoutinesChart(width: 1100)
            defer { close(window) }
            // The Routines window is a single `Window`, kept while closed, so its view stays.
            window.orderOut(nil)
            NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
            window.makeKeyAndOrderFront(nil)
            // The viewer is modal, so the Inbox behind it isn't in the accessibility tree
            // while the viewer is up. Wait for the window, then look for Close.
            try await poll("the window to come back") {
                window.contentView?.layoutSubtreeIfNeeded()
                return window.isVisible && window.contentView != nil
            }
            await Task.yield()
            window.contentView?.layoutSubtreeIfNeeded()
            let viewerBack = labelled("Close", in: window) != nil
            #expect(!viewerBack, "the picture viewer came back")
            let inboxBack = labelled(containing: "Inbox", in: window) != nil
            #expect(inboxBack, "the Inbox didn't come back")
        }

        private final class NoSignIn: SignInPresenter {
            func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {}
            func dismiss() {}
        }

        private func openRoutinesChart(width: CGFloat) async throws -> NSWindow {
            let modeKey = AllRoutinesView.Mode.key
            UserDefaults.standard.set(AllRoutinesView.Mode.inbox.rawValue, forKey: modeKey)
            let window = show(RoutinesWindow(model: AppModel.demo()), width: width, height: 760)
            await Task.yield()
            window.contentView?.layoutSubtreeIfNeeded()
            var opened = false
            // From the bottom: the backups result is the Inbox's oldest, so its row is the last.
            // Top down, the clicks went to the Show picker and the newer results first, and the
            // narrow test then found Close outside the window. A click that leaves the Inbox stops.
            for row in rowButtons(in: window).reversed() {
                guard UserDefaults.standard.string(forKey: modeKey) == AllRoutinesView.Mode.inbox.rawValue
                else { break }
                click(row, in: window)
                await Task.yield()
                window.contentView?.layoutSubtreeIfNeeded()
                if labelled(containing: "Restore last night", in: window) != nil
                    || labelled(containing: "Restored", in: window) != nil
                {
                    opened = true
                    break
                }
                if let close = labelled("Close Result", in: window) {
                    _ = close.accessibilityPerformPress?()
                    await Task.yield()
                    window.contentView?.layoutSubtreeIfNeeded()
                }
            }
            try #require(opened, "the backups result didn't open")
            var chart: NSView?
            var last: CGRect?
            // In, and still: a click while it slid went where it had been, and the picture never
            // opened (seen here, 27 December 2026).
            try await poll("the chart to slide in") {
                window.contentView?.layoutSubtreeIfNeeded()
                chart = chartButton(in: window)
                guard let chart else { return false }
                let frame = chart.convert(chart.bounds, to: nil)
                defer { last = frame }
                let bounds = window.contentView?.bounds ?? .zero
                return frame == last && bounds.contains(CGPoint(x: frame.midX, y: frame.midY))
            }
            click(try #require(chart), in: window)
            try await poll("the picture to open") { labelled("Close", in: window) != nil }
            return window
        }

        /// Every viewer button, Close included, and the picture's name, lie inside the window.
        /// Close can be pressed.
        private func expectBarInside(_ window: NSWindow) async throws {
            var titles = ["Copy", "Save As", "Share", "Zoom Out", "Zoom In", "Close"]
            if labelled("Show in Chat", in: window) != nil { titles.insert("Show in Chat", at: 0) }
            // The buttons were there before the resize: wait for the bar to come in to the new
            // width, which a run one test at a time read before it had.
            try await poll("the viewer bar to settle inside the window") {
                window.contentView?.layoutSubtreeIfNeeded()
                let bounds = window.contentView?.bounds ?? .zero
                let inside = titles.allSatisfy { title in
                    guard let frame = labelled(title, in: window)?.accessibilityFrame?() else { return false }
                    let local = window.contentView?.convert(window.convertFromScreen(frame), from: nil) ?? .null
                    return bounds.contains(local)
                }
                return inside && nameFrame(in: window).map(bounds.contains) == true
            }
            let bounds = window.contentView?.bounds ?? .zero
            for title in titles {
                let button = try #require(labelled(title, in: window), "\(title) is missing")
                let frame = try #require(button.accessibilityFrame?())
                let local = window.contentView?.convert(window.convertFromScreen(frame), from: nil) ?? .null
                #expect(bounds.contains(local), "\(title) lies outside the window")
            }
            let close = try #require(labelled("Close", in: window))
            #expect(close.isAccessibilityEnabled?() != false, "Close can't be pressed")
            let closeFrame = try #require(close.accessibilityFrame?())
            let closeLocal = window.contentView?.convert(window.convertFromScreen(closeFrame), from: nil) ?? .null
            let hit = window.contentView?.hitTest(
                window.contentView?.convert(CGPoint(x: closeLocal.midX, y: closeLocal.midY), to: nil) ?? .zero)
            #expect(hit != nil, "Close can't be hit")
            let name = try #require(nameFrame(in: window), "the picture's name is missing")
            #expect(bounds.contains(name), "the picture's name lies outside the window")
            let font = NSFont.systemFont(ofSize: 14, weight: .semibold)
            let full = ("cpu-overnight.png" as NSString).size(withAttributes: [.font: font]).width
            #expect(name.width + 1 >= full, "the picture's name is cut short")
        }

        private func nameFrame(in window: NSWindow) -> CGRect? {
            guard let content = window.contentView,
                let view = firstView(in: content, where: { $0.identifier?.rawValue == "picture-viewer-name" })
            else { return nil }
            return view.convert(view.bounds, to: content)
        }

        private func show(_ view: some View, width: CGFloat, height: CGFloat) -> NSWindow {
            let window = NSWindow(
                contentRect: NSRect(x: 40, y: 40, width: width, height: height), styleMask: [.titled, .resizable],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: view.environment(\.accessibilityEnabled, true))
            window.makeKeyAndOrderFront(nil)
            window.contentView?.layoutSubtreeIfNeeded()
            return window
        }

        private func close(_ window: NSWindow) {
            window.contentView = nil
            window.close()
        }

        private func rowButtons(in window: NSWindow) -> [NSView] {
            guard let content = window.contentView else { return [] }
            var rows: [NSView] = []
            collectRows(in: content, into: &rows)
            return rows.sorted { $0.convert($0.bounds, to: nil).maxY > $1.convert($1.bounds, to: nil).maxY }
        }

        private func collectRows(in view: NSView, into rows: inout [NSView]) {
            if String(describing: type(of: view)).contains("FocusRingView"), view.bounds.width > 200 {
                rows.append(view)
            }
            for child in view.subviews { collectRows(in: child, into: &rows) }
        }

        private func chartButton(in window: NSWindow) -> NSView? {
            guard let content = window.contentView else { return nil }
            return firstView(in: content) { view in
                String(describing: type(of: view)).contains("FocusRingView") && view.bounds.width > 200
                    && view.bounds.height > 100
            }
        }

        private func firstView(in view: NSView, where match: (NSView) -> Bool) -> NSView? {
            if match(view) { return view }
            for child in view.subviews {
                if let found = firstView(in: child, where: match) { return found }
            }
            return nil
        }

        private func click(_ target: AnyObject, in window: NSWindow) {
            let point: CGPoint
            if let view = target as? NSView {
                point = view.convert(CGPoint(x: view.bounds.midX, y: view.bounds.midY), to: nil)
            } else if let frame = target.accessibilityFrame?(), frame.width > 1, frame.height > 1 {
                point = window.convertPoint(fromScreen: CGPoint(x: frame.midX, y: frame.midY))
            } else {
                return
            }
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                guard
                    let event = NSEvent.mouseEvent(
                        with: type, location: point, modifierFlags: [],
                        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                        context: nil, eventNumber: 0, clickCount: 1, pressure: 1)
                else { return }
                window.sendEvent(event)
            }
        }

        private func labelled(_ label: String, in window: NSWindow) -> AnyObject? {
            find(in: window) { $0 == label }
        }

        private func labelled(containing text: String, in window: NSWindow) -> AnyObject? {
            find(in: window) { $0.contains(text) }
        }

        private func find(in window: NSWindow, match: (String) -> Bool) -> AnyObject? {
            var seen = Set<ObjectIdentifier>()
            return element(in: window, match: match, seen: &seen)
        }

        private func element(in root: Any, match: (String) -> Bool, seen: inout Set<ObjectIdentifier>) -> AnyObject? {
            let object = root as AnyObject
            guard seen.insert(ObjectIdentifier(object)).inserted else { return nil }
            let value = (root as? NSObject).flatMap { object -> String? in
                guard object.responds(to: NSSelectorFromString("accessibilityValue")) else { return nil }
                return object.value(forKey: "accessibilityValue") as? String
            }
            let name = [object.accessibilityLabel?(), value].compactMap { $0 }.first { !$0.isEmpty }
            if object.isAccessibilityElement?() == true, let name, match(name) { return object }
            for child in object.accessibilityChildren?() ?? [] {
                if let found = element(in: child, match: match, seen: &seen) { return found }
            }
            return nil
        }
    }
#endif
