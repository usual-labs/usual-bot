#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Going to a message far up a long chat (Find's Return, a search result, a quote, a pin)
    /// builds the rows around it, not every row between it and the newest: in the demo's Scribe
    /// chat, 800 rows up, that held the Mac for seconds (December 2026). Counted by the rows Find
    /// knows are built (`FindMark`), which are also the only ones typing in Find goes to.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6)), .focusTurn) struct FarJumpTests {
        /// A jump the test makes itself, as a search result's would come.
        @MainActor @Observable final class Jumps {
            var jump: MessageJump?
        }

        /// The chat as the thread pane shows it: Find's bars over it, and a jump handed back once
        /// it's taken.
        private struct Pane: View {
            let thread: ChatThread
            let finder: ChatFinder
            let jumps: Jumps

            var body: some View {
                TranscriptView(
                    thread: thread, agentName: "Scribe", jump: jumps.jump ?? finder.jump,
                    jumped: { [finder, jumps] in
                        jumps.jump = nil
                        finder.jumpTaken()
                    }
                )
                .chatFinding(
                    finder, chat: "scribe", isRoom: false, items: { [thread] in thread.state.items },
                    hasAll: { true })
            }
        }

        private let model = AppModel.demo()
        private let finder = ChatFinder()
        private let jumps = Jumps()
        private let window = FocusWindow.make(width: 900, height: 800)
        private let counts = RowCounts()

        /// How many times each item's row is built now in each pane, from Find's marks coming
        /// and going (`ChatFinder.heard`).
        @MainActor final class RowCounts {
            private var built: [ObjectIdentifier: [Int: Int]] = [:]
            private(set) var most = 0
            /// The pane counted for each chat: other suites' panes run alongside. A room's, whose
            /// finder is its own, is the first heard once it's `watch`ed.
            private var finders: [Contact.ID: ObjectIdentifier] = [:]
            private var watched: Set<Contact.ID> = []

            func count(_ finder: ChatFinder, for chat: Contact.ID) { finders[chat] = ObjectIdentifier(finder) }
            func watch(_ chat: Contact.ID) { watched.insert(chat) }

            func heard(_ finder: ChatFinder, _ chat: Contact.ID, _ item: Int, _ shown: Bool) {
                let pane = ObjectIdentifier(finder)
                if finders[chat] == nil, watched.contains(chat) { finders[chat] = pane }
                guard finders[chat] == pane else { return }
                built[pane, default: [:]][item, default: 0] += shown ? 1 : -1
                most = max(most, built[pane]?[item] ?? 0)
            }

            /// The rows of `chat` built now.
            func rows(of chat: Contact.ID) -> Set<Int> {
                guard let pane = finders[chat] else { return [] }
                return Set((built[pane] ?? [:]).filter { $0.value > 0 }.keys)
            }
        }

        private var thread: ChatThread { model.threads["scribe"]! }
        private var items: [TranscriptItem] { thread.state.items }
        private var built: Set<Int> { finder.builtRows(in: "scribe") }

        private func show() {
            counts.count(finder, for: "scribe")
            // Added to what other suites hear, never in place of it: they run alongside.
            let earlier = ChatFinder.heard
            ChatFinder.heard = { [counts] in
                earlier?($0, $1, $2, $3)
                counts.heard($0, $1, $2, $3)
            }
            window.contentView = NSHostingView(rootView: Pane(thread: thread, finder: finder, jumps: jumps))
        }

        /// Lays out and lets the main queue run until `done`, however long a busy runner takes
        /// (the suite's time limit ends a hang). The transcript's own work waits for the main
        /// queue (`ScrollTracker.later`), which a nested run loop wouldn't give it.
        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { window.contentView?.layoutSubtreeIfNeeded() }, until: done
            )
        }

        /// Time passing at a hand's pace, with the window laid out and the main queue running.
        private func pass(_ seconds: Double) async {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the time between a hand's wheel steps is what's being modelled.
                try? await Task.sleep(for: .milliseconds(5))
            }
        }

        private func scrollView(in view: NSView? = nil) -> TranscriptScrollView? {
            guard let view = view ?? window.contentView else { return nil }
            if let scroll = view as? TranscriptScrollView { return scroll }
            return view.subviews.lazy.compactMap { scrollView(in: $0) }.first
        }

        /// The text field the keyboard is in, by its placeholder.
        private var focusedField: String? {
            guard let editor = window.firstResponder as? NSTextView, let field = editor.delegate as? NSTextField
            else { return nil }
            return field.placeholderString
        }

        /// A message of yours about 50 items in: about 830 up from the newest.
        private var farUp: Int {
            items[50...].first { if case .user = $0.content { true } else { false } }!.id
        }

        /// The items given a row of their own, in order: what Find marks.
        private var rowItems: [Int] {
            let showsTools = UserDefaults.standard.bool(forKey: AppPreferences.advancedViewKey)
            return TranscriptView.rows(
                of: items, cardsAt: items.count, folding: BotExchange.all(in: items), showingTools: showsTools
            ).compactMap { row -> Int? in
                if case .item(let index, _) = row { items[index].id } else { nil }
            }
        }

        /// What's built is one unbroken run of the chat's rows (`rows`, in order), each built once.
        private func builtInOrderOnce(
            _ built: Set<Int>? = nil, of rows: [Int]? = nil, sourceLocation: SourceLocation = #_sourceLocation
        ) {
            let mine = (rows ?? rowItems).map((built ?? self.built).contains)
            if let first = mine.firstIndex(of: true), let last = mine.lastIndex(of: true) {
                #expect(mine[first...last].allSatisfy { $0 }, "a row skipped", sourceLocation: sourceLocation)
            }
            #expect(counts.most <= 1, "a row built twice", sourceLocation: sourceLocation)
        }

        /// Opened, then Scribe's chat cut after its first `count` messages (as a reload does), for a
        /// test that scrolls all the way down: each lot below lays out every row built so far, so
        /// walking 800 rows took most of a minute, and nothing about a lot changes with how many
        /// came before. The match Find goes to and the December 8 rows under it, where the stop
        /// was seen, are in it, and its newest page is still a far jump away from them.
        private func openedShort(_ count: Int = 400) async throws {
            try await opened()
            let history = Array(DemoChats.history(DemoChats.scribe, endingAt: .now).prefix(count))
            // Ending on a reply, as the chat does: a tool line last has no row to be built.
            let end = history.lastIndex { $0.role == "assistant" } ?? history.count - 1
            thread.replaceTranscript(with: Array(history[...end]))
            let newest = try #require(items.last?.id)
            try await wait("the shorter chat's newest") { built.contains(newest) }
        }

        private func opened() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
        }

        private func jump(to item: Int) async throws {
            jumps.jump = MessageJump(contactID: "scribe", itemID: item)
            try await wait("the jump") { built.contains(item) && jumps.jump == nil }
        }

        /// Turns of a wheel down, a few steps each and a pause after, as a hand does, until
        /// `done`.
        private func scrollDown(
            _ scroll: TranscriptScrollView, sourceLocation: SourceLocation = #_sourceLocation,
            checking check: (() -> Void)? = nil, until done: () -> Bool
        ) async throws {
            for _ in 0..<1_000 where !done() {
                scroll.startLiveScroll()
                for _ in 0..<8 {
                    scroll.scroll(toOffset: min(scroll.viewport.offset + 300, scroll.viewport.end))
                    await pass(0.016)
                }
                scroll.endLiveScroll()
                await pass(0.25)
                if let check { check() } else { builtInOrderOnce(sourceLocation: sourceLocation) }
            }
            #expect(done(), sourceLocation: sourceLocation)
        }

        @Test func aJumpFarUpBuildsTheRowsAroundTheMessageOnly() async throws {
            try #require(items.count > 800)
            try await opened()
            try await jump(to: farUp)
            // The message, a few rows either side of it, and nothing near the newest.
            #expect(built.count <= TranscriptWindow.jumpPad + TranscriptWindow.around + 1 + TranscriptWindow.page)
            #expect(built.allSatisfy { $0 < farUp + 100 })
            builtInOrderOnce()
        }

        /// Seen on screen: ⌘F "noted for tomorrow", Return, Esc, then scrolling down stopped at a
        /// row from December 8 with the way back still showing. Scrolled the way a hand does, every
        /// row from the match to the newest is built, in order, once.
        @Test func scrollingDownFromAFindJumpReachesTheNewest() async throws {
            try await openedShort()
            finder.open()
            finder.query = "noted for tomorrow"
            finder.queryChanged()
            await finder.searched()
            try #require(!finder.matches.isEmpty)
            finder.step(by: 1)
            let match = finder.matches[finder.current]
            try await wait("the match") { built.contains(match) }
            // A far jump: a window of its own, short of the newest.
            #expect(!built.contains(try #require(items.last?.id)))
            finder.close()
            let scroll = try #require(scrollView())
            let newest = try #require(items.last?.id)
            try await scrollDown(scroll) { built.contains(newest) }
            let start = try #require(rowItems.firstIndex(of: match))
            #expect(Set(rowItems[start...]).isSubset(of: built))
            builtInOrderOnce()
        }

        /// End and ⌘↓ that reach the conversation mean the newest message, not the end of what's
        /// built: their page, as the way back builds it, and nothing between. The scroll view
        /// itself never has the keyboard (it doesn't take it); keys reach it passed up from a
        /// view inside it that doesn't use them.
        @Test func theEndKeyGoesToTheNewestFromAJump() async throws {
            try await opened()
            try await jump(to: farUp)
            let scroll = try #require(scrollView())
            scroll.keyDown(with: key(119, "\u{F72B}", [.function]))
            let newest = try #require(items.last?.id)
            try await wait("the newest page") { built.contains(newest) && !built.contains(farUp) }
            #expect(built.count <= TranscriptWindow.held + TranscriptWindow.fillLot)
            builtInOrderOnce()
            // ⌘↓ too, from a jump again.
            try await jump(to: farUp)
            scroll.keyDown(with: key(125, "\u{F701}", [.command, .function, .numericPad]))
            try await wait("the newest page") { built.contains(newest) && !built.contains(farUp) }
            #expect(!TranscriptScrollView.goesToEnd(key(125, "\u{F701}", [.shift, .command, .function])))
            #expect(!TranscriptScrollView.goesToEnd(key(125, "\u{F701}", [.function])))
        }

        /// With words selected in a message, the keyboard is in that message's text: End and ⌘↓
        /// still mean the newest message, not that message's end.
        @Test func theEndKeyFromAMessagesWordsGoesToTheNewest() async throws {
            try await opened()
            let newest = try #require(items.last?.id)
            for code: UInt16 in [119, 125] {
                try await jump(to: farUp)
                let words = try #require(view(SelectableTextView.self))
                #expect(window.makeFirstResponder(words))
                window.sendEvent(
                    code == 119
                        ? key(119, "\u{F72B}", [.function]) : key(125, "\u{F701}", [.command, .function, .numericPad]))
                try await wait("the newest page") { built.contains(newest) && !built.contains(farUp) }
            }
        }

        /// The message box beside the chat, and something else that takes keys (the sidebar's
        /// list, where ↓ and ⌘↓ go to the next chat).
        private struct Boxed: View {
            let pane: Pane
            @Bindable var draft: Draft
            let other: KeyTaker

            var body: some View {
                VStack {
                    pane
                    TextField("Message", text: $draft.text, axis: .vertical)
                    KeyTakerView(taker: other).frame(width: 20, height: 20)
                }
            }
        }

        @MainActor @Observable final class Draft {
            var text = ""
        }

        /// A view outside the conversation that takes the keys it's given.
        @MainActor final class KeyTaker: NSView {
            private(set) var taken: [UInt16] = []
            override var acceptsFirstResponder: Bool { true }
            override func keyDown(with event: NSEvent) { taken.append(event.keyCode) }
        }

        private struct KeyTakerView: NSViewRepresentable {
            let taker: KeyTaker
            func makeNSView(context: Context) -> KeyTaker { taker }
            func updateNSView(_ view: KeyTaker, context: Context) {}
        }

        /// With the keyboard in the message box (empty, or with a draft) End and ⌘↓ are the
        /// box's own, as they always were: ⌘↓ goes to the draft's end, and the chat stays where
        /// it is. Anywhere else outside the conversation they're that view's, as ⌘↓ in the
        /// sidebar's list is the next chat.
        @Test func theEndKeysInTheMessageBoxStayTheBoxs() async throws {
            let draft = Draft()
            let other = KeyTaker()
            show()
            window.contentView = NSHostingView(
                rootView: Boxed(pane: Pane(thread: thread, finder: finder, jumps: jumps), draft: draft, other: other))
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            try await jump(to: farUp)
            let field = try #require(view(NSTextField.self) { $0.isEditable })
            for text in ["", "First line\nSecond line"] {
                draft.text = text
                window.contentView?.layoutSubtreeIfNeeded()
                #expect(window.makeFirstResponder(field))
                let editor = try #require(window.firstResponder as? NSTextView)
                editor.setSelectedRange(NSRange(location: 0, length: 0))
                window.sendEvent(key(119, "\u{F72B}", [.function]))
                window.sendEvent(key(125, "\u{F701}", [.command, .function, .numericPad]))
                // SwiftUI's field editor is one for the process: another window's field takes it
                // while this test waits, and then `editor` is that field's text, not this box's.
                #expect(editor.selectedRange().location == (editor.string as NSString).length)
                #expect(editor.string == text)
                await pass(0.3)
                #expect(built.contains(farUp))
                #expect(!built.contains(newest))
            }
            #expect(window.makeFirstResponder(other))
            window.sendEvent(key(125, "\u{F701}", [.command, .function, .numericPad]))
            window.sendEvent(key(119, "\u{F72B}", [.function]))
            await pass(0.3)
            #expect(other.taken == [125, 119])
            #expect(built.contains(farUp))
            #expect(!built.contains(newest))
        }

        /// The first view of `type` in the window, front to back.
        private func view<V: NSView>(_ type: V.Type, in root: NSView? = nil, where test: (V) -> Bool = { _ in true })
            -> V?
        {
            guard let root = root ?? window.contentView else { return nil }
            if let found = root as? V, test(found) { return found }
            for sub in root.subviews {
                if let found = view(type, in: sub, where: test) { return found }
            }
            return nil
        }

        private func key(_ code: UInt16, _ characters: String, _ modifiers: NSEvent.ModifierFlags) -> NSEvent {
            NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0,
                windowNumber: window.windowNumber, context: nil, characters: characters,
                charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code)!
        }

        /// The way back to the newest from a message you send builds their page in place of the
        /// window, not what's between.
        @Test func sendingFromAWindowShortOfTheNewestBuildsOnlyTheirPage() async throws {
            try await opened()
            try await jump(to: farUp)
            thread.state.sendLocally("Back to the newest")
            let newest = try #require(items.last?.id)
            try await wait("the newest page") { built.contains(newest) && !built.contains(farUp) }
            #expect(built.count <= TranscriptWindow.held + TranscriptWindow.fillLot)
        }

        /// A reply arriving while you read far up leaves you there, and builds nothing near the
        /// newest; End then reaches it.
        @Test func aReplyArrivingWhileJumpedLeavesTheWindowAlone() async throws {
            try await opened()
            try await jump(to: farUp)
            thread.state.apply(
                GatewayEvent(type: "message.interim", sessionID: "s1", seq: nil, payload: ["text": "A reply"]))
            let reply = try #require(items.last?.id)
            await pass(0.3)
            #expect(built.contains(farUp))
            #expect(!built.contains(reply))
            #expect(built.allSatisfy { $0 < farUp + 200 })
            try #require(scrollView()).scrollToEndOfDocument(nil)
            try await wait("the reply") { built.contains(reply) && !built.contains(farUp) }
        }

        /// A reload numbers the items afresh: the message jumped to isn't kept by its old number,
        /// which is another message now. The chat goes back to its newest page.
        @Test func aReloadWhileJumpedShowsTheNewest() async throws {
            try await opened()
            try await jump(to: farUp)
            thread.replaceTranscript(
                with: (0..<400).map { HistoryMessage(role: $0 % 2 == 0 ? "user" : "assistant", text: "Message \($0)") })
            let newest = try #require(items.last?.id)
            try await wait("the newest page") { built.contains(newest) && !built.contains(farUp) }
            #expect(built.count <= TranscriptWindow.held + TranscriptWindow.fillLot)
        }

        /// Return in Find jumps far up and the keyboard stays in Find's field, so Esc closes it:
        /// the keys themselves, as typed.
        @Test func escClosesFindAfterReturnJumpedFarUp() async throws {
            try await opened()
            finder.open()
            finder.query = "noted for tomorrow"
            finder.queryChanged()
            await finder.searched()
            try #require(!finder.matches.isEmpty)
            try await wait("Find's field") { focusedField == "Find in this chat" }
            window.sendEvent(key(36, "\r", []))
            try await wait("the jump") {
                finder.matches.indices.contains(finder.current) && built.contains(finder.matches[finder.current])
            }
            let match = finder.matches[finder.current]
            #expect(match < items.count - 100)
            await pass(0.3)
            #expect(focusedField == "Find in this chat")
            window.sendEvent(key(53, "\u{1B}", []))
            try await wait("Find to close") { !finder.isFinding }
        }

        /// However you go about the chat (a jump, up, down, back to the newest, another jump),
        /// each row is built once and what's built runs unbroken in the chat's order.
        @Test func noRowIsBuiltTwiceWhicheverWayYouGo() async throws {
            try await openedShort()
            let scroll = try #require(scrollView())
            try await jump(to: farUp)
            builtInOrderOnce()
            // Up a few screens.
            for _ in 0..<4 {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: 0)
                await pass(0.3)
                scroll.endLiveScroll()
                await pass(0.3)
                builtInOrderOnce()
            }
            // Down a few screens.
            let below = built.max() ?? 0
            try await scrollDown(scroll) { (built.max() ?? 0) > below + 30 }
            scroll.scrollToEndOfDocument(nil)
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) && !built.contains(farUp) }
            builtInOrderOnce()
            try await jump(to: farUp + 40)
            builtInOrderOnce()
        }
        private struct RoomShown: View {
            let contact: Contact
            let room: RoomThread
            let jumps: Jumps

            var body: some View {
                RoomPane(
                    contact: contact, members: [], room: room, agents: [:], jump: jumps.jump,
                    jumped: { [jumps] in jumps.jump = nil })
            }
        }

        /// A room goes the same way: a jump far up builds the rows around the message, scrolling
        /// down builds each row once to the newest, and End goes back to the newest page from a
        /// jump, without what's between.
        @Test func aRoomJumpsFarUpAndScrollsBackDown() async throws {
            // The demo's room with its long history.
            let model = AppModel.demo(longConversations: true)
            let contact = try #require(model.sidebarContacts.first { $0.name == "Launch crew" })
            let room = try #require(model.room(for: contact))
            let items = room.state.items
            try #require(items.count > 100)
            let showsTools = UserDefaults.standard.bool(forKey: AppPreferences.advancedViewKey)
            let rows = items.filter { (showsTools || !$0.isToolActivity) && $0.content != .user("") }.map(\.id)
            counts.watch(contact.id)
            // Added to what other suites hear, never in place of it: they run alongside.
            let earlier = ChatFinder.heard
            ChatFinder.heard = { [counts] in
                earlier?($0, $1, $2, $3)
                counts.heard($0, $1, $2, $3)
            }
            window.contentView = NSHostingView(rootView: RoomShown(contact: contact, room: room, jumps: jumps))
            let built = { [counts] in counts.rows(of: contact.id) }
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built().contains(newest) }
            func jump(to target: Int) async throws {
                jumps.jump = MessageJump(contactID: contact.id, itemID: target)
                try await wait("the jump") { built().contains(target) && jumps.jump == nil }
                #expect(built().count <= TranscriptWindow.jumpPad + TranscriptWindow.around + 1 + TranscriptWindow.page)
                #expect(!built().contains(newest))
                builtInOrderOnce(built(), of: rows)
            }
            // Near the oldest edge, with fewer rows above it than a window has either side.
            let oldest = items[10].id
            try await jump(to: oldest)
            let scroll = try #require(scrollView())
            scroll.keyDown(with: key(119, "\u{F72B}", [.function]))
            try await wait("the newest page") { built().contains(newest) && !built().contains(oldest) }
            // Far enough above the newest page for a window of its own, with about 70 rows to
            // scroll back down through: each lot lays out every row built so far.
            let target = items[items.count - 70].id
            try await jump(to: target)
            try await scrollDown(scroll, checking: { builtInOrderOnce(built(), of: rows) }) {
                built().contains(newest)
            }
            #expect(Set(rows[rows.firstIndex(of: target)!...]).isSubset(of: built()))
        }
    }
#endif
