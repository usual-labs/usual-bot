#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: a chat's header has a ••• whose first item is Voice Call; a room's ••• has none.
    /// The + menu offers Dictate. Fake ears hear a take started from the box, never the microphone.
    ///
    /// Opening the + menu needs the window on screen: off-screen, AppKit never puts the popup up.
    /// The click is queued so the wait can read the open menu. Choosing a menu item needs the
    /// test helper to be the active app, which it isn't, so the take is started from the mic
    /// after Dictate is shown: Dictate calls the same `startDictation()`.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MacMoreMenuTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        @MainActor @Observable final class Flags {
            var calling = false
            var showsExport = false
            var showsAllowed = false
        }

        private let model = AppModel.demo()
        private let draft = Draft()
        private let ears = TestEars()
        private let frames = Frames()
        private let flags = Flags()
        private let finder = ChatFinder()
        private let window = FocusWindow.make(width: 900, height: 700, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func show(_ view: some View, width: CGFloat = 900, height: CGFloat = 700) {
            closeMenus()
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

        private func closeMenus() {
            for extra in NSApp.windows where String(describing: type(of: extra)).contains("PopupMenu") {
                extra.close()
            }
        }

        /// A click queued on the main queue so the test can read the menu the click opens.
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

        /// Titles of the open popup, top to bottom, from each item's field.
        private func openMenuTitles() -> [String] {
            var rows: [(CGFloat, String)] = []
            func walk(_ view: NSView) {
                if String(describing: type(of: view)).contains("MenuItemTextField"),
                    let field = view as? NSTextField, !field.stringValue.isEmpty
                {
                    rows.append((field.convert(field.bounds, to: nil).midY, field.stringValue))
                }
                for child in view.subviews { walk(child) }
            }
            for extra in NSApp.windows where String(describing: type(of: extra)).contains("PopupMenu") {
                if let content = extra.contentView { walk(content) }
            }
            return rows.sorted { $0.0 > $1.0 }.map(\.1)
        }

        private func chatPane() throws -> some View {
            let contact = try #require(model.contacts.first { $0.id == "atlas" })
            let thread = model.thread(for: contact)
            return ThreadPane(
                contact: contact, members: [], thread: thread, toggleProfile: {}
            )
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

        /// The ••• items laid out, so their order can be read without AppKit's menu tracking.
        private func chatItems() throws -> some View {
            let contact = try #require(model.contacts.first { $0.id == "atlas" })
            return VStack(alignment: .leading) {
                ChatMoreItems(
                    contact: contact, thread: model.thread(for: contact), toggleProfile: {}, finder: finder,
                    calling: Bindable(flags).calling, showsExport: Bindable(flags).showsExport,
                    showsAllowed: Bindable(flags).showsAllowed)
            }
            .environment(\.screens, model)
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
        }

        private func roomItems() -> some View {
            VStack(alignment: .leading) { RoomMoreItems(chat: "atlas", finder: finder) }
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
        }

        @Test func aChatsHeaderHasAMoreMenuWhoseFirstItemIsVoiceCall() async throws {
            show(try chatPane())
            try await wait("the chat to lay out") { frames.each["attach"] != nil }
            #expect(frames.each["more"] != nil, "no More in \(frames.each.keys.sorted())")
            frames.each = [:]
            show(try chatItems(), width: 400, height: 400)
            try await wait("Voice Call") { frames.each["voiceCall"] != nil && frames.each["findInChat"] != nil }
            let call = try #require(frames.each["voiceCall"])
            let find = try #require(frames.each["findInChat"])
            #expect(call.minY < find.minY, "Voice Call \(call) Find \(find)")
        }

        @Test func aRoomsMoreMenuHasNoVoiceCall() async throws {
            show(try roomPane())
            try await wait("the room to lay out") { frames.each["attach"] != nil }
            #expect(frames.each["more"] != nil, "no More in \(frames.each.keys.sorted())")
            frames.each = [:]
            show(roomItems(), width: 400, height: 300)
            try await wait("Find in Room") { frames.each["findInRoom"] != nil }
            #expect(frames.each["voiceCall"] == nil, "\(frames.each.keys.sorted())")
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

        @Test func thePlusMenuOffersDictateAndChoosingItStartsDictation() async throws {
            show(box().frame(height: 300, alignment: .bottom), width: 600, height: 300)
            try await wait("the + button") { frames.each["attach"] != nil && frames.each["mic"] != nil }
            try click("attach")
            try await wait("the open + menu") { !openMenuTitles().isEmpty }
            #expect(openMenuTitles().contains("Dictate"), "\(openMenuTitles())")
            closeMenus()
            try click("mic")
            try await wait("dictation to start") { ears.began }
            #expect(ears.began)
        }
    }
#endif
