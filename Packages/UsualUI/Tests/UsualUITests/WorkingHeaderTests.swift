#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac chat: while a reply runs, the line under the Bot's name says what it is doing in a
    /// fixed few words, and Stop is the box's corner button. The Bot's reasoning shows nowhere,
    /// and nothing sits above the box.
    ///
    /// One window, as `ThreadPane` hosts a chat. Stop is pressed through the button's
    /// accessibility action, not a mouse click: a click here waits on AppKit's tracking.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct WorkingHeaderTests {
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let model = AppModel.demo()
        private let frames = Frames()
        private let window = FocusWindow.make(width: 900, height: 700, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))
        private static let thought =
            "I'm splitting the plan into two parts: the trial behind the existing search box, and a fallback."

        private func pane(_ id: String) throws -> some View {
            let contact = try #require(model.contacts.first { $0.id == id })
            let thread = model.thread(for: contact)
            return ThreadPane(contact: contact, members: [], thread: thread, toggleProfile: {})
                .environment(\.screens, model)
                .environment(\.drafts, model.drafts)
                .environment(\.accessibilityEnabled, true)
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        private func show(_ id: String) throws {
            frames.each = [:]
            host.rootView = AnyView(try pane(id).frame(width: 900, height: 700))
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
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() },
                seen: { "\(frames.each.keys.sorted())" }, until: done)
        }

        private func elements(_ matches: (String) -> Bool) -> [AnyObject] {
            var found: [AnyObject] = []
            func walk(_ element: Any) {
                let object = element as AnyObject
                if object.isAccessibilityElement?() == true, let label = object.accessibilityLabel?(), matches(label) {
                    found.append(object)
                }
                for child in object.accessibilityChildren?() ?? [] { walk(child) }
            }
            walk(host)
            return found
        }

        /// The box and what's in its row, for a failure to say which of them changed: only CI's
        /// runner (macOS 27.0.1, December 2026) saw the box change height as a reply ended.
        private func parts() -> String {
            ["messageBox", "field", "attach", "mic", "boxStop", "send"]
                .map { name in "\(name) \(frames.each[name].map { "\($0.minY)+\($0.height)" } ?? "none")" }
                .joined(separator: ", ")
        }

        private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
            GatewayEvent(type: type, sessionID: "sample", seq: nil, payload: payload)
        }

        @Test func aRunningReplyPutsWorkingUnderTheNameAndStopInTheCorner() async throws {
            let contact = try #require(model.contacts.first { $0.id == "ops" })
            let thread = model.thread(for: contact)
            try #require(thread.state.isRunning)
            // Ops's reasoning, as Hermes sends it with `show_reasoning` on, after its command started.
            thread.apply(event("reasoning.delta", ["text": .string(Self.thought)]))
            try #require(thread.state.live.thought != nil)
            try show("ops")
            try await wait("the header and the box") {
                frames.each["replyStatus"] != nil && frames.each["boxStop"] != nil && frames.each["mic"] != nil
                    && frames.each["attach"] != nil
            }

            #expect(frames.each["replyLine"] == nil, "a line above the box: \(frames.each.keys.sorted())")
            #expect(frames.each["working"] == nil, "the transcript drew a working row")
            let name = try #require(frames.each["name"])
            let status = try #require(frames.each["replyStatus"])
            #expect(name.contains(status.insetBy(dx: 1, dy: 1)), "status \(status) outside the name \(name)")
            // "Working", not the Bot's reasoning or the command.
            #expect(
                NameLine.choose(
                    link: nil, reply: WorkingRow.words(for: thread.state), workingSince: nil,
                    advanced: false) == .reply("Working", since: thread.state.replyBegan))
            // VoiceOver reads it with the name, and not what the Bot said.
            let heard = elements { $0.hasPrefix(contact.name) && $0.contains("Working") }
            #expect(!heard.isEmpty, "VoiceOver doesn't hear Working with the name")
            // The reasoning is nowhere: not on screen, not for VoiceOver.
            #expect(elements { $0.contains("splitting the plan") }.isEmpty, "VoiceOver hears the reasoning")

            // Stop: the corner button, filled, the size of Send, right of the mic.
            let stop = try #require(frames.each["boxStop"])
            let mic = try #require(frames.each["mic"])
            #expect(abs(stop.width - mic.width) < 1 && abs(stop.height - mic.height) < 1, "Stop \(stop) mic \(mic)")
            #expect(stop.minX >= mic.maxX, "Stop \(stop) left of the mic \(mic)")
            // From #403's test: in the box's own row, level with +.
            let attach = try #require(frames.each["attach"])
            #expect(abs(stop.midY - attach.midY) < 1, "Stop \(stop) isn't in the box's row, + \(attach)")
            #expect(frames.each["send"] == nil)
            #expect(!elements { $0 == "Stop" }.isEmpty, "no button VoiceOver calls Stop")

            let box = try #require(frames.each["messageBox"])
            let running = parts()

            let button = try #require(elements { $0 == "Stop" }.first)
            _ = button.accessibilityPerformPress?()
            try await wait("the reply to end") { !thread.state.isRunning }
            try await wait("Stop and the status to go") {
                frames.each["boxStop"] == nil && frames.each["replyStatus"] == nil
            }
            #expect(frames.each["mic"] != nil, "the corner isn't the mic again")
            #expect(
                abs((frames.each["messageBox"]?.height ?? 0) - box.height) < 0.5,
                "the box changed height: running \(running), ended \(parts())")
        }

        /// The box keeps its height through a reply, the conversation's bottom with it, and the
        /// bar and the name don't move.
        @Test func nothingJumpsAsAReplyStartsAndEnds() async throws {
            let contact = try #require(model.contacts.first { $0.id == "atlas" })
            let thread = model.thread(for: contact)
            try #require(!thread.state.isRunning)
            try show("atlas")
            try await wait("the box") { frames.each["messageBox"] != nil && frames.each["name"] != nil }
            let before = try #require(frames.each["messageBox"])
            let idleName = try #require(frames.each["name"])
            let idleHeader = try #require(frames.each["header"])

            thread.state.sendLocally("Draft the plan for Forge.")
            thread.apply(event("reasoning.delta", ["text": .string(Self.thought)]))
            try await wait("the reply's status") { frames.each["replyStatus"] != nil }
            let during = try #require(frames.each["messageBox"])
            let workingName = try #require(frames.each["name"])
            let workingHeader = try #require(frames.each["header"])
            #expect(elements { $0.contains("splitting the plan") }.isEmpty, "VoiceOver hears the reasoning")
            thread.apply(event("tool.start", ["tool_id": "t1", "name": "terminal", "context": "ls"]))

            thread.apply(event("message.complete", ["text": "The plan is in Forge's chat."]))
            try await wait("the reply to end") { !thread.state.isRunning && frames.each["replyStatus"] == nil }
            let after = try #require(frames.each["messageBox"])

            #expect(before == during, "box before \(before) during \(during)")
            #expect(during == after, "box during \(during) after \(after)")
            // The bar and the name's place in it stay put: only the line under the name changes.
            #expect(idleHeader == workingHeader, "header idle \(idleHeader) working \(workingHeader)")
            #expect(idleName.minX == workingName.minX && idleName.minY == workingName.minY)
            #expect(idleName.height == workingName.height, "name idle \(idleName) working \(workingName)")
            #expect(frames.each["header"] == idleHeader)
        }
    }

    /// The name block in the bar: idle and working it starts at the same place and is as tall, and
    /// a long line stops at the bar's edge instead of pushing past it.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct NameBlockPlaceTests {
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private func frames(_ reply: WorkingRow.Words?, width: CGFloat = 600) async throws -> [String: CGRect] {
            let frames = Frames()
            let window = FocusWindow.make(width: width, height: 120, style: [.borderless])
            let contact = Contact(id: "atlas", name: "Atlas")
            let host = NSHostingView(
                rootView: AnyView(
                    NamePill(contact: contact, members: [], reply: reply, action: {})
                        .environment(\.testFrames) { name, frame in frames.each[name] = frame }
                        .frame(width: width, height: 120, alignment: .leading)))
            host.frame = NSRect(x: 0, y: 0, width: width, height: 120)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
            defer { window.orderOut(nil) }
            try await poll(
                "the name", step: { host.layoutSubtreeIfNeeded() }, seen: { "\(frames.each.keys.sorted())" }
            ) {
                frames.each["name"] != nil && (reply == nil) == (frames.each["replyStatus"] == nil)
            }
            return frames.each
        }

        @Test func theNameKeepsItsPlaceAsAReplyStartsAndEnds() async throws {
            let idle = try #require(try await frames(nil)["name"])
            for words in [
                WorkingRow.Words(text: "Working", since: .now.addingTimeInterval(-12)),
                WorkingRow.Words(text: "Working", since: .now.addingTimeInterval(-3_900)),
                WorkingRow.Words(text: "Typing"),
            ] {
                let working = try #require(try await frames(words)["name"])
                #expect(
                    working.minX == idle.minX && working.minY == idle.minY, "\(words.text): \(working) idle \(idle)")
                #expect(working.height == idle.height, "\(words.text): \(working) idle \(idle)")
            }
        }

        @Test func aLongLineStopsAtTheBarsEdge() async throws {
            let words = WorkingRow.Words(text: "Working", since: .now.addingTimeInterval(-3_900))
            let shown = try await frames(words, width: 120)
            let status = try #require(shown["replyStatus"])
            #expect(status.maxX <= 120.5, "the line \(status) runs past a 120 pt bar")
        }
    }
#endif
