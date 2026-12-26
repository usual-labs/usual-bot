#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A two-finger swipe to the right over a Mac message, as the trackpad event tests make one,
    /// on the demo's real chat. Off unless `USUALBOT_EVENT_TESTS=1`.
    @MainActor
    @Suite(
        .serialized, .enabled(if: ProcessInfo.processInfo.environment["USUALBOT_EVENT_TESTS"] == "1"),
        EventTestRun())
    struct ReplySwipeEventTests {
        final class Frames {
            var ids: [Int] = []
        }

        /// A conversation scroll view with one reply that holds a wide table, as the times tests
        /// host sideways content.
        @MainActor final class TableChat {
            let window: NSWindow
            let view: TranscriptScrollView
            let reply = ReplySwipe()
            let reveal = TimeReveal()

            static let markdown =
                "Here's the table.\n\n| " + (1...12).map { "Column \($0)" }.joined(separator: " | ") + " |\n|"
                + String(repeating: " --- |", count: 12) + "\n| "
                + (1...12).map { "a cell that runs on \($0)" }.joined(separator: " | ") + " |"

            init(replied: Frames) {
                window = NSWindow(
                    contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.borderless],
                    backing: .buffered, defer: false)
                window.isReleasedWhenClosed = false
                TimeSwipe.reduceMotionForTests = false
                view = TranscriptScrollView()
                let item = TranscriptItem(id: 7_600_001, content: .assistant(Self.markdown), date: .now)
                let host = NSHostingView(
                    rootView: ItemView(item: item, agentName: "Ops")
                        .environment(
                            \.messageActions,
                            MessageActions(reply: { replied.ids.append($0.id) })
                        )
                        .environment(reply)
                        .environment(reveal)
                        .frame(width: 800, height: 900, alignment: .top))
                host.sizingOptions = []
                view.hold(host)
                window.contentView = view
                view.frame = NSRect(x: 0, y: 0, width: 800, height: 600)
                view.measured(900)
                view.used(CGRect(x: 0, y: 0, width: 800, height: 900))
                view.times.reveal = reveal
                view.times.replySwipe = reply
                settle()
            }

            func close() { window.close() }

            func settle(_ seconds: TimeInterval = 0.05) {
                let end = Date().addingTimeInterval(seconds)
                repeat {
                    window.contentView?.layoutSubtreeIfNeeded()
                    _ = RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.01))
                } while Date() < end
            }

            func sideways() -> NSScrollView? {
                func find(_ view: NSView) -> [NSScrollView] {
                    view.subviews.flatMap { sub in
                        ((sub as? NSScrollView).map { [$0] } ?? []) + find(sub)
                    }
                }
                return find(view.documentView!).first {
                    ($0.documentView?.bounds.width ?? 0) > $0.documentVisibleRect.width + 1
                }
            }

            func send(
                _ steps: [TimeSwipeEventTests.Step], at point: CGPoint, to target: ((NSEvent) -> Void)? = nil
            ) {
                let app = NSApplication.shared
                TimeSwipeEventTests.Chat.nested {
                    for step in steps {
                        app.postEvent(TimeSwipeEventTests.event(step, at: point, inverted: true), atStart: false)
                    }
                    var dispatched = 0
                    while let event = app.nextEvent(
                        matching: .scrollWheel, until: nil, inMode: .default, dequeue: true)
                    {
                        if let target { target(event) } else { self.view.scrollWheel(with: event) }
                        self.settle(0)
                        dispatched += 1
                        if dispatched > 4 * steps.count + 4 { break }
                    }
                }
                settle(0.3)
            }
        }

        final class NoSignIn: SignInPresenter {
            func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {}
            func dismiss() {}
        }

        @MainActor final class DemoChat {
            let model: AppModel
            let window: NSWindow
            let defaults: UserDefaults
            let suite: String
            let chat: Contact.ID

            init(chat: Contact.ID) {
                self.chat = chat
                model = AppModel.demo()
                suite = "UsualUITests.ReplySwipe.\(UUID().uuidString)"
                defaults = UserDefaults(suiteName: suite)!
                defaults.set(chat, forKey: AppModel.selectedContactKey)
                window = NSWindow(
                    contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760), styleMask: [.titled],
                    backing: .buffered, defer: false)
                window.isReleasedWhenClosed = false
                window.contentView = NSHostingView(
                    rootView: RootView(model: model, presenter: NoSignIn()).defaultAppStorage(defaults))
                settle()
            }

            func close() {
                window.contentView = nil
                defaults.removePersistentDomain(forName: suite)
            }

            func settle(_ seconds: TimeInterval = 0.05) {
                let end = Date().addingTimeInterval(seconds)
                repeat {
                    window.contentView?.layoutSubtreeIfNeeded()
                    _ = RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.01))
                } while Date() < end
            }

            var scroll: TranscriptScrollView? {
                func find(_ view: NSView) -> TranscriptScrollView? {
                    if let scroll = view as? TranscriptScrollView, !scroll.isHiddenOrHasHiddenAncestor {
                        return scroll
                    }
                    return view.subviews.lazy.compactMap(find).first
                }
                return window.contentView.flatMap(find)
            }

            var quotes: [DraftQuote] { model.drafts[quotes: chat] }

            /// A replyable message in the conversation: its hit view, which a room's rows have too.
            func messagePoint() -> CGPoint? {
                guard let scroll, let document = scroll.documentView else { return nil }
                func hits(_ view: NSView) -> [NSView] {
                    let mine =
                        String(describing: type(of: view)).contains("HitView") && view.bounds.width > 40
                            && view.bounds.height > 12 ? [view] : []
                    return mine + view.subviews.flatMap(hits)
                }
                let visible = scroll.documentVisibleRect
                for hit in hits(document) {
                    let frame = hit.convert(hit.bounds, to: nil)
                    let mid = CGPoint(x: frame.midX, y: frame.midY)
                    if visible.contains(document.convert(mid, from: nil)) { return mid }
                }
                return nil
            }

            func sideways() -> NSScrollView? {
                guard let document = scroll?.documentView else { return nil }
                func find(_ view: NSView) -> [NSScrollView] {
                    view.subviews.flatMap { sub in
                        ((sub as? NSScrollView).map { [$0] } ?? []) + find(sub)
                    }
                }
                return find(document).first {
                    ($0.documentView?.bounds.width ?? 0) > $0.documentVisibleRect.width + 1
                }
            }

            func send(
                _ steps: [TimeSwipeEventTests.Step], at point: CGPoint, inverted: Bool = true,
                to target: ((NSEvent) -> Void)? = nil
            ) {
                let app = NSApplication.shared
                TimeSwipeEventTests.Chat.nested {
                    for step in steps {
                        app.postEvent(
                            TimeSwipeEventTests.event(step, at: point, inverted: inverted), atStart: false)
                    }
                    var dispatched = 0
                    while let event = app.nextEvent(
                        matching: .scrollWheel, until: nil, inMode: .default, dequeue: true)
                    {
                        if let target { target(event) } else { self.scroll?.scrollWheel(with: event) }
                        self.settle(0)
                        dispatched += 1
                        if dispatched > 4 * steps.count + 4 { break }
                    }
                }
                settle(1.2)
            }
        }

        private func open(_ id: Contact.ID) async throws -> DemoChat {
            let chat = DemoChat(chat: id)
            try await poll("the \(id) chat's messages") {
                chat.settle()
                return chat.scroll != nil && chat.messagePoint() != nil
            }
            return chat
        }

        @Test func aRightwardSwipePastTheThresholdOverAMessageReplies() async throws {
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            #expect(chat.quotes.isEmpty)
            chat.send(
                TimeSwipeEventTests.gesture((0..<8).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }),
                at: point)
            #expect(!chat.quotes.isEmpty)
            let box = chat.window.firstResponder as? NSTextView
            #expect(box?.isEditable == true)
        }

        @Test func aRightwardSwipeShortOfTheThresholdDoesNothing() async throws {
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            chat.send(
                TimeSwipeEventTests.gesture((0..<3).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }),
                at: point)
            #expect(chat.quotes.isEmpty)
        }

        @Test func aVerticalFirstGestureNeverReplies() async throws {
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            chat.send(
                TimeSwipeEventTests.gesture(
                    [TimeSwipeEventTests.Step(dx: 0, dy: -8)]
                        + (0..<8).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }),
                at: point)
            #expect(chat.quotes.isEmpty)
        }

        /// With Reduce Motion too, as CI's runners have it: there the lift left the times open.
        @Test(arguments: [false, true])
        func aLeftwardSwipeStillShowsTimesAndNeverReplies(reduceMotion: Bool) async throws {
            TimeSwipe.reduceMotionForTests = reduceMotion
            defer { TimeSwipe.reduceMotionForTests = nil }
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            chat.send(
                [TimeSwipeEventTests.Step(phase: .mayBegin), TimeSwipeEventTests.Step(dx: -6, dy: 0, phase: .began)]
                    + [TimeSwipeEventTests.Step(dx: -20, dy: 0)],
                at: point)
            #expect(chat.scroll?.times.reveal?.isOpen == true)
            #expect(chat.quotes.isEmpty)
            chat.send([TimeSwipeEventTests.Step(phase: .ended)], at: point)
            #expect(chat.scroll?.times.reveal?.isOpen == false)
        }

        @Test func momentumAfterALiftDoesNothing() async throws {
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            chat.send(
                TimeSwipeEventTests.gesture(
                    (0..<3).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }, coast: [20, 16, 12, 8]),
                at: point)
            #expect(chat.quotes.isEmpty)
        }

        @Test func overASidewaysScrollingTableTheTableScrolls() throws {
            let replied = Frames()
            let chat = TableChat(replied: replied)
            defer { chat.close() }
            let table = try #require(chat.sideways())
            table.contentView.scroll(to: NSPoint(x: 48, y: 0))
            table.reflectScrolledClipView(table.contentView)
            chat.settle()
            let before = table.documentVisibleRect.minX
            #expect(before > 1)
            let frame = table.convert(table.bounds, to: nil)
            let point = CGPoint(x: frame.midX, y: frame.midY)
            let under = try #require(
                chat.window.contentView?.superview?.hitTest(
                    chat.window.contentView!.superview!.convert(point, from: nil)))
            chat.send(
                TimeSwipeEventTests.gesture((0..<6).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }),
                at: point, to: { under.scrollWheel(with: $0) })
            #expect(replied.ids.isEmpty)
            #expect(table.documentVisibleRect.minX < before)
        }

        @Test func aWheelMouseDoesNothing() async throws {
            let chat = try await open("forge")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            let wheel = (0..<8).map { _ in
                TimeSwipeEventTests.Step(dx: 12, dy: 0, phase: .none, precise: false)
            }
            chat.send(wheel, at: point)
            #expect(chat.quotes.isEmpty)
        }

        @Test func aRoomsMessageReplies() async throws {
            let chat = try await open("room:launch")
            defer { chat.close() }
            let point = try #require(chat.messagePoint())
            chat.send(
                TimeSwipeEventTests.gesture((0..<8).map { _ in TimeSwipeEventTests.Step(dx: 12, dy: 0) }),
                at: point)
            #expect(!chat.quotes.isEmpty)
        }
    }
#endif
