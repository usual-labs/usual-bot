#if os(macOS)
    import AppKit
    import Testing
    import WebKit

    @testable import UsualUI

    /// A widget's page in real WebKit: a send carries a tap only when you really tapped. Clicks
    /// are made as AppKit events, which WebKit marks trusted; a page's own `el.click()` and timers
    /// aren't.
    ///
    /// Every wait here is for the page's own message, not for a time or a number of tries: the
    /// suite's tests share the main thread, and on a busy runner a turn on it can take seconds.
    /// How long a tap lets a widget send (`WidgetIntent.tapWindow`) is tested with a given clock,
    /// in HermesKit's `WidgetSendTests`.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(10)))
    struct WidgetGestureTests {
        private static let html = """
            <a id="again" role="button" data-hermes-send="Check again"
              style="display:block;position:absolute;left:0;top:0;width:200px;height:100px">Check again</a>
            """

        /// What the page has told the app, and the tests waiting on it.
        @MainActor private final class Box {
            var requests: [WidgetSendRequest] = []
            /// The page has reported its size: its scripts are in and it's laid out.
            var laidOut = false
            private var waiting: [(done: () -> Bool, resume: CheckedContinuation<Void, Never>)] = []

            func heard(_ message: WidgetMessage) {
                switch message {
                case .send(let request):
                    requests.append(request)
                    request.reply(.sent)
                case .size: laidOut = true
                }
                waiting.removeAll { waiter in
                    guard waiter.done() else { return false }
                    waiter.resume.resume()
                    return true
                }
            }

            /// Returns once `done`, checked each time the page says something. The suite's time
            /// limit cancels a wait the page never answers, which ends it with an error.
            func until(_ done: @escaping () -> Bool) async throws {
                if done() { return }
                await withTaskCancellationHandler {
                    await withCheckedContinuation { waiting.append((done, $0)) }
                } onCancel: {
                    Task { @MainActor in self.letGo() }
                }
                try Task.checkCancellation()
            }

            private func letGo() {
                waiting.forEach { $0.resume.resume() }
                waiting.removeAll()
            }
        }

        private func open() async throws -> (WKWebView, NSWindow, Box) {
            let box = Box()
            let frame = WidgetFrame(
                html: Self.html,
                theme: WidgetPage.Theme(
                    dark: false, foreground: "black", mutedForeground: "gray", accent: "blue", border: "gray",
                    card: "white", fontSize: 15),
                scrolls: false, canSend: true
            ) { box.heard($0) }
            let coordinator = frame.makeCoordinator()
            let view = frame.make(coordinator)
            let window = NSWindow(
                contentRect: NSRect(x: -10_000, y: -10_000, width: 300, height: 200), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            view.frame = NSRect(x: 0, y: 0, width: 300, height: 200)
            window.contentView = view
            window.orderFrontRegardless()
            // Keeps the coordinator, which the view holds only weakly.
            objc_setAssociatedObject(view, "coordinator", coordinator, .OBJC_ASSOCIATION_RETAIN)
            // The size report runs at the document's end, after the tap and send scripts that
            // run at its start: a click from here on reaches them. The view's first, empty
            // page has none of the scripts, so it never reports.
            try await box.until { box.laidOut }
            return (view, window, box)
        }

        private func click(_ view: WKWebView, _ window: NSWindow) {
            // Inside the link, at the page's top left: the web view is flipped.
            let point = view.convert(CGPoint(x: CGFloat(50), y: CGFloat(50)), to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(
                    with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                if type == .leftMouseDown { view.mouseDown(with: event) } else { view.mouseUp(with: event) }
            }
        }

        @Test func aRealClickOnADataHermesSendElementCarriesItsTap() async throws {
            let (view, window, box) = try await open()
            defer { window.close() }
            let clicked = ContinuousClock.now
            click(view, window)
            try await box.until { !box.requests.isEmpty }
            let request = try #require(box.requests.first)
            #expect(request.body as? String == "Check again")
            // This click's tap, not one from before it.
            let tappedAt = try #require(request.tappedAt)
            #expect(tappedAt >= clicked)
        }

        @Test func aScriptedClickOrATimerCarriesNoTap() async throws {
            let (view, window, box) = try await open()
            defer { window.close() }
            _ = try? await view.evaluateJavaScript(
                """
                document.getElementById("again").click();
                document.getElementById("again").dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
                setTimeout(function() { window.hermes.send("Clear old logs") }, 10);
                """)
            try await box.until { box.requests.count == 2 }
            #expect(box.requests.map { $0.body as? String } == ["Check again", "Clear old logs"])
            #expect(box.requests.allSatisfy { $0.tappedAt == nil })
        }
    }
#endif
