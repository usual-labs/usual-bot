#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Routines window's picture viewer, at the window's narrowest and after the window closes.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct PictureViewerWindowTests {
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
                width: 1100, height: 720)
            defer { close(window) }
            // The chart sits above the newest messages, so the transcript is scrolled up to it.
            var chart: NSView?
            try await poll("the chart to appear") {
                window.contentView?.layoutSubtreeIfNeeded()
                chart = chartButton(in: window)
                guard let chart else {
                    scrollTranscriptUp(in: window)
                    return false
                }
                let middle = chart.convert(CGPoint(x: chart.bounds.midX, y: chart.bounds.midY), to: nil)
                let height = window.contentView?.bounds.height ?? window.frame.height
                let placed =
                    middle.x > 0 && middle.x < window.frame.width && middle.y > 80
                    && middle.y < height - 80
                if !placed { scrollTranscriptUp(in: window) }
                return placed
            }
            click(try #require(chart), in: window)
            try await poll("the picture to open") {
                window.contentView?.layoutSubtreeIfNeeded()
                return nameFrame(in: window) != nil
            }
            window.setContentSize(NSSize(width: 520, height: 640))
            try await expectBarInside(window)
        }

        private func scrollTranscriptUp(in window: NSWindow) {
            guard let content = window.contentView,
                let scroll = firstView(in: content, where: { $0 is NSScrollView && $0.bounds.height > 200 })
                    as? NSScrollView
            else { return }
            let clip = scroll.contentView
            let next = max(0, clip.bounds.origin.y - 180)
            clip.scroll(to: NSPoint(x: clip.bounds.origin.x, y: next))
            scroll.reflectScrolledClipView(clip)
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
            for row in rowButtons(in: window) {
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
            try await poll("the chart to slide in") {
                window.contentView?.layoutSubtreeIfNeeded()
                chart = chartButton(in: window)
                guard let chart else { return false }
                let middle = chart.convert(CGPoint(x: chart.bounds.midX, y: chart.bounds.midY), to: nil)
                return middle.x > 0 && middle.x < window.frame.width
            }
            click(try #require(chart), in: window)
            try await poll("the picture to open") { labelled("Close", in: window) != nil }
            return window
        }

        /// Every viewer button, Close included, and the picture's name, lie inside the window.
        /// Close can be pressed.
        private func expectBarInside(_ window: NSWindow) async throws {
            try await poll("the viewer bar to settle") {
                window.contentView?.layoutSubtreeIfNeeded()
                return labelled("Close", in: window) != nil && labelled("Share", in: window) != nil
            }
            let bounds = window.contentView?.bounds ?? .zero
            var titles = ["Copy", "Save As", "Share", "Zoom Out", "Zoom In", "Close"]
            if labelled("Show in Chat", in: window) != nil { titles.insert("Show in Chat", at: 0) }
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
