#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: only the name is over a chat, in a capsule. The call, Find, and the Bot's computer,
    /// browser and terminal are buttons in its profile, which act on the chat beside it, and items
    /// in the name's menu, Voice Call first; a room's menu has no call.
    /// Fake ears hear a take started from the box, never the microphone.
    ///
    /// No test here opens a real menu. Its tracking loop runs nested in the test process: closing
    /// its window left the loop running, so every test after it waited on a run loop mode that
    /// never came, and ending the loop stopped the process's own run loop, which ends the process
    /// as if every test had passed. The + menu's Dictate calls the mic's `startDictation()`.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MacMoreMenuTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let model = AppModel.demo()
        private let draft = Draft()
        private let ears = TestEars()
        private let frames = Frames()
        private let controls = ChatControls()
        private let window = FocusWindow.make(width: 900, height: 700, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func show(_ view: some View, width: CGFloat = 900, height: CGFloat = 700) {
            window.setContentSize(NSSize(width: width, height: height))
            host.rootView = AnyView(view.frame(width: width, height: height))
            host.frame = NSRect(x: 0, y: 0, width: width, height: height)
            window.setFrameOrigin(NSPoint(x: 80, y: 80))
            window.contentView = host
            window.makeKeyAndOrderFront(nil)
            host.layoutSubtreeIfNeeded()
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        /// A click queued on the main queue, as AppKit delivers one.
        private func click(_ name: String) throws {
            let frame = try #require(frames.each[name], "no \(name) in \(frames.each.keys.sorted())")
            let y = host.isFlipped ? frame.midY : host.bounds.height - frame.midY
            let point = host.convert(CGPoint(x: frame.midX, y: y), to: nil)
            DispatchQueue.main.async {
                for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                    let event = NSEvent.mouseEvent(
                        with: type, location: point, modifierFlags: [],
                        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: self.window.windowNumber,
                        context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                    self.window.sendEvent(event)
                }
            }
        }

        private func atlas() throws -> Contact { try #require(model.contacts.first { $0.id == "atlas" }) }

        /// `hasProfile`: as in the main window; a chat's own window has none beside it.
        private func chatPane(hasProfile: Bool = true) throws -> some View {
            let contact = try atlas()
            let thread = model.thread(for: contact)
            return ThreadPane(
                contact: contact, members: [], thread: thread, toggleProfile: hasProfile ? {} : nil
            )
            .environment(\.chatControls, controls)
            .environment(\.screens, model)
            .environment(\.drafts, model.drafts)
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
        }

        private func roomPane() throws -> some View {
            let contact = try #require(
                model.contacts.first {
                    if case .room = $0.kind { true } else { false }
                })
            let room = try #require(model.room(for: contact))
            let byID = Dictionary(uniqueKeysWithValues: model.contacts.map { ($0.id, $0) })
            let members = ContactList.members(of: contact, in: byID)
            return RoomPane(contact: contact, members: members, room: room, agents: byID)
                .environment(\.drafts, model.drafts)
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        /// The name's menu laid out, so their order can be read without AppKit's menu tracking.
        private func chatItems() throws -> some View {
            let contact = try atlas()
            return VStack(alignment: .leading) {
                ChatMoreItems(contact: contact, thread: model.thread(for: contact), controls: controls)
            }
            .environment(\.screens, model)
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
        }

        private func roomItems() -> some View {
            VStack(alignment: .leading) { RoomMoreItems(chat: "atlas", finder: controls.finder) }
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        /// The buttons at the top of the Bot's profile.
        private func profileButtons() throws -> some View {
            let contact = try atlas()
            return ChatActions(contact: contact, thread: model.thread(for: contact), controls: controls, look: .buttons)
                .environment(\.screens, model)
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        private static let actions = ["more", "voiceCall", "findInChat", "computer", "browser", "terminal"]

        @Test(arguments: [true, false]) func onlyTheNameIsOverAChat(hasProfile: Bool) async throws {
            show(try chatPane(hasProfile: hasProfile))
            let contact = try atlas()
            // The pane asks what the Bot has; the buttons would show once it knows.
            try await wait("the chat to lay out") {
                frames.each["attach"] != nil && model.screen(for: contact).hasScreen
                    && model.browser(for: contact).isAvailable
            }
            let name = try #require(frames.each["name"], "no name in \(frames.each.keys.sorted())")
            // Its own size: with a style a menu ignores, AppKit adds a grey box round it.
            #expect(name.height == ThreadPane.barItemHeight, "\(name)")
            #expect(abs(name.midX - 450) <= 1, "\(name)")
            #expect(Self.actions.filter { frames.each[$0] != nil } == [])
        }

        @Test func onlyTheNameIsOverARoom() async throws {
            show(try roomPane())
            try await wait("the room to lay out") { frames.each["attach"] != nil }
            let name = try #require(frames.each["name"], "no name in \(frames.each.keys.sorted())")
            #expect(name.height == ThreadPane.barItemHeight, "\(name)")
            #expect(abs(name.midX - 450) <= 1, "\(name)")
            #expect(Self.actions.filter { frames.each[$0] != nil } == [])
        }

        @Test func theNamesMenuStartsWithVoiceCallAndARoomsHasNone() async throws {
            show(try chatItems(), width: 400, height: 500)
            try await wait("Voice Call") { frames.each["voiceCall"] != nil && frames.each["findInChat"] != nil }
            let call = try #require(frames.each["voiceCall"])
            let find = try #require(frames.each["findInChat"])
            #expect(call.minY < find.minY, "Voice Call \(call) Find \(find)")
            frames.each = [:]
            show(roomItems(), width: 400, height: 300)
            try await wait("Find in Room") { frames.each["findInRoom"] != nil }
            #expect(frames.each["voiceCall"] == nil, "\(frames.each.keys.sorted())")
        }

        @Test func theProfilesButtonsActOnTheChatBesideIt() async throws {
            let contact = try atlas()
            await model.screen(for: contact).refresh()
            await model.browser(for: contact).refresh()
            show(try profileButtons(), width: 370, height: 80)
            try await wait("the buttons") {
                ["voiceCall", "findInChat", "computer", "browser"].allSatisfy { frames.each[$0] != nil }
            }
            try click("voiceCall")
            try await wait("the call to start") { controls.calling }
            controls.calling = false
            try click("findInChat")
            try await wait("Find to open") { controls.finder.isFinding }
            controls.finder.close()

            // The pane opens its bar for a Find asked of what it shares.
            frames.each = [:]
            show(try chatPane())
            try await wait("the chat to lay out") { frames.each["attach"] != nil }
            #expect(frames.each["findBar"] == nil)
            controls.finder.open()
            try await wait("the find bar") { frames.each["findBar"] != nil }
        }

        private func box() -> some View {
            @Bindable var draft = draft
            let ears = ears
            let frames = frames
            return MessageBox(
                conversation: "atlas", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop",
                attaching: AttachmentSending(
                    attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                    send: { _, _ in true }, takesVoiceNotes: true),
                startCall: {}, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }, opensListening: false, bar: false))
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
            .transaction { $0.disablesAnimations = true }
            .frame(width: 600)
        }

        @Test func theMicBesideThePlusStartsDictation() async throws {
            show(box().frame(height: 300, alignment: .bottom), width: 600, height: 300)
            try await wait("the + button") { frames.each["attach"] != nil && frames.each["mic"] != nil }
            try click("mic")
            try await wait("dictation to start") { ears.began }
            #expect(ears.began)
        }
    }
#endif
