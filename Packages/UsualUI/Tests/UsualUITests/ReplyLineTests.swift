#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac chat: while a reply runs, a line above the box says what the Bot is doing, with Stop.
    /// The box keeps the mic, and the transcript has no working row of its own.
    ///
    /// One window, as `ThreadPane` hosts a chat. `ops` in the demo has a reply running. Stop is
    /// pressed through the button's accessibility action, not a mouse click: a click here waits
    /// on AppKit's tracking.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct ReplyLineTests {
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let model = AppModel.demo()
        private let frames = Frames()
        private let window = FocusWindow.make(width: 900, height: 700, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func pane() throws -> some View {
            let contact = try #require(model.contacts.first { $0.id == "ops" })
            let thread = model.thread(for: contact)
            return ThreadPane(contact: contact, members: [], thread: thread, toggleProfile: {})
                .environment(\.screens, model)
                .environment(\.drafts, model.drafts)
                .environment(\.accessibilityEnabled, true)
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        private func show() throws {
            frames.each = [:]
            host.rootView = AnyView(try pane().frame(width: 900, height: 700))
            host.frame = NSRect(x: 0, y: 0, width: 900, height: 700)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
            host.layoutSubtreeIfNeeded()
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        private func labelled(_ label: String) -> AnyObject? {
            func walk(_ element: Any) -> AnyObject? {
                let object = element as AnyObject
                if object.isAccessibilityElement?() == true, object.accessibilityLabel?() == label {
                    return object
                }
                for child in object.accessibilityChildren?() ?? [] {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            return walk(host)
        }

        @Test func aRunningReplyPutsStopOnTheLineAboveTheBox() async throws {
            let contact = try #require(model.contacts.first { $0.id == "ops" })
            let thread = model.thread(for: contact)
            try #require(thread.state.isRunning)
            try show()
            try await wait("the chat to lay out") { frames.each["attach"] != nil && frames.each["mic"] != nil }

            #expect(frames.each["boxStop"] == nil, "the box still has Stop: \(frames.each.keys.sorted())")
            let line = try #require(frames.each["replyLine"], "no reply line in \(frames.each.keys.sorted())")
            let stop = try #require(frames.each["stop"], "no Stop on the reply line: \(frames.each.keys.sorted())")
            #expect(frames.each["working"] == nil, "the transcript still has a working row")
            #expect(abs(line.height - 32) < 8, "reply line height \(line.height)")
            #expect(abs(stop.width - 62) < 4 && abs(stop.height - 24) < 4, "Stop \(stop.size)")
            let box = try #require(frames.each["mic"] ?? frames.each["attach"])
            #expect(stop.maxX <= line.maxX + 1)
            #expect(stop.minY >= line.minY - 1 && stop.maxY <= line.maxY + 1)
            #expect(line.maxY <= box.minY + 4, "reply line \(line) box \(box)")

            let button = try #require(
                labelled("Stop") ?? labelled(ComposerStop.label(thread: thread, name: contact.name)))
            _ = button.accessibilityPerformPress?()
            try await wait("the reply to end") { !thread.state.isRunning }
            try await wait("the reply line to go") { frames.each["replyLine"] == nil && frames.each["stop"] == nil }
            #expect(frames.each["replyLine"] == nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["stop"] == nil, "\(frames.each.keys.sorted())")
        }
    }

    /// The box's Stop label, as `Composer` names it.
    @MainActor private enum ComposerStop {
        static func label(thread: ChatThread, name: String) -> String {
            thread.goalPhase == .working ? "Stop the reply, not the goal" : "Stop \(name)"
        }
    }
#endif
