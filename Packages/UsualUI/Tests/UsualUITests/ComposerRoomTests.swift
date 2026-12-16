#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// Each kept conversation on the Mac leaves room for its own chat's message box, though the
    /// kept chats share one box (`ComposerRooms`). Built with the real bars and scroll view, in a
    /// window that isn't on screen. It covers the wiring: each measure reaches its own chat's
    /// scroll view, and the one taken while the room above the box is still the last chat's is
    /// passed over, also when the box's height doesn't change with the switch. What went wrong on
    /// screen, a height read as it was being written, doesn't happen here; `ComposerRoomsTests`
    /// covers that a chat can't take another chat's height.
    @MainActor struct ComposerRoomTests {
        @MainActor @Observable final class Pane {
            var chat: Contact.ID = "forge"
            var kept: [Contact.ID] = ["forge"]
            /// How tall each chat's bars and box are. Finch and Scribe are as tall as each other,
            /// so a switch between them changes only whose box it is.
            var stacks: [Contact.ID: CGFloat] = ["forge": 132, "atlas": 166, "finch": 60, "scribe": 60]
            /// Chats with a bar over the box (`showsOverComposer`), which takes less room above it.
            var barred: Set<Contact.ID> = ["forge"]
            @ObservationIgnored let sights = KeptSights()

            func show(_ chat: Contact.ID) {
                if !kept.contains(chat) { kept.append(chat) }
                self.chat = chat
                sights.show(chat, of: kept)
            }
        }

        /// The rooms each conversation had under it, in order.
        @MainActor final class Seen {
            var rooms: [Contact.ID: [CGFloat]] = [:]
            /// Each conversation's AppKit scroll view, found from inside its messages.
            var scrolls: [Contact.ID: NSScrollView] = [:]
        }

        /// Finds the scroll view it's in.
        struct ScrollFinder: NSViewRepresentable {
            let found: (NSScrollView) -> Void

            func makeNSView(context: Context) -> Probe { Probe(found: found) }
            func updateNSView(_ view: Probe, context: Context) {}

            final class Probe: NSView {
                let found: (NSScrollView) -> Void

                init(found: @escaping (NSScrollView) -> Void) {
                    self.found = found
                    super.init(frame: .zero)
                }

                @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

                override func viewDidMoveToWindow() {
                    super.viewDidMoveToWindow()
                    if let scroll = enclosingScrollView { found(scroll) }
                }
            }
        }

        /// A kept conversation: like `KeptTranscript`, equal while it shows the same, so a switch
        /// doesn't build it again.
        struct Conversation: View, @MainActor Equatable {
            let chat: Contact.ID
            let seen: Seen
            let sight: ConversationSight
            let composerRoom: CGFloat?

            var body: some View {
                ConversationScroll {
                    ForEach(0..<40, id: \.self) { Text(verbatim: "\(chat) \($0)") }
                    ScrollFinder { [seen, chat] in seen.scrolls[chat] = $0 }.frame(height: 1)
                }
                .environment(\.conversationSight, sight)
                .onGeometryChange(for: CGFloat.self) {
                    $0.safeAreaInsets.bottom
                } action: { [seen, chat] in
                    seen.rooms[chat, default: []].append($0)
                }
                .leavesRoomForComposer(composerRoom)
            }

            static func == (lhs: Self, rhs: Self) -> Bool {
                lhs.chat == rhs.chat && lhs.sight === rhs.sight && lhs.composerRoom == rhs.composerRoom
            }
        }

        struct Window: View {
            let pane: Pane
            let seen: Seen
            @State private var rooms = ComposerRooms()

            var body: some View {
                ZStack {
                    ForEach(pane.kept, id: \.self) { chat in
                        Conversation(
                            chat: chat, seen: seen, sight: pane.sights.sight(of: chat, shown: chat == pane.chat),
                            composerRoom: rooms.room(for: chat)
                        )
                        .equatable()
                    }
                }
                .chatBars(chat: pane.chat, measured: { _ = rooms.take($0) }) {
                    Text(verbatim: pane.chat)
                } bottom: {
                    if pane.barred.contains(pane.chat) {
                        Color.gray.frame(height: pane.stacks[pane.chat] ?? 0).showsOverComposer()
                    } else {
                        Color.gray.frame(height: pane.stacks[pane.chat] ?? 0)
                    }
                }
            }
        }

        private let pane = Pane()
        private let seen = Seen()
        private let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 600, height: 700), styleMask: [.titled], backing: .buffered,
            defer: false)

        init() {
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: Window(pane: pane, seen: seen))
            settle()
        }

        private func settle() {
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        /// The room a chat's conversation should leave: its bars and box with the margins
        /// `ChatBars` puts around them, and the floor's clearance.
        private func room(for chat: Contact.ID) -> CGFloat {
            let top = pane.barred.contains(chat) ? ThreadPane.composerTopRoomUnderBars : ThreadPane.composerTopRoom
            return (pane.stacks[chat] ?? 0) + top + ThreadPane.composerBottomMargin + ComposerFloor.clearance
        }

        /// How far the newest message ends above the room the conversation leaves for the box.
        private func spaceUnderNewest(_ chat: Contact.ID) -> CGFloat? {
            guard let scroll = seen.scrolls[chat], let document = scroll.documentView else { return nil }
            return (scroll.contentView.bounds.maxY - scroll.contentInsets.bottom) - document.frame.maxY
        }

        @Test func goingBackAndForthEachChatKeepsItsOwnRoom() {
            for chat in ["atlas", "forge", "atlas", "forge", "finch", "scribe", "finch", "atlas", "forge"] {
                pane.show(chat)
                settle()
                #expect(abs(spaceUnderNewest(chat) ?? -1) < 1, "\(chat) at its end")
                for kept in pane.kept {
                    #expect(seen.rooms[kept]?.last == room(for: kept), "\(kept), after showing \(chat)")
                    #expect(
                        seen.scrolls[kept]?.contentInsets.bottom == room(for: kept),
                        "\(kept)'s scroll view, after showing \(chat)")
                }
            }
        }

        /// Once a chat's box is measured, the chat never has another room: not another chat's, and
        /// not its own with the last chat's room above the box.
        @Test func aChatHasOnlyItsOwnRoomOnceMeasured() {
            for chat in ["atlas", "forge", "finch", "scribe", "atlas", "finch", "forge"] {
                pane.show(chat)
                settle()
            }
            for chat in pane.kept {
                let rooms = seen.rooms[chat] ?? []
                // Before its first measure, a chat leaves only the floor's clearance.
                let measured = rooms.drop { $0 == ComposerFloor.clearance }
                #expect(!measured.isEmpty, "\(chat) was measured")
                #expect(measured.allSatisfy { $0 == room(for: chat) }, "\(chat): \(rooms)")
            }
        }

        /// A chat's bars change while it's out of sight: it's right once it's back.
        @Test func aChatWhoseBoxChangedOutOfSightLeavesTheNewRoom() {
            pane.show("atlas")
            settle()
            pane.stacks["forge"] = 200
            pane.show("forge")
            settle()
            #expect(abs(spaceUnderNewest("forge") ?? -1) < 1)
            #expect(seen.scrolls["forge"]?.contentInsets.bottom == room(for: "forge"))
            #expect(seen.rooms["atlas"]?.last == room(for: "atlas"))
        }
    }
#endif
