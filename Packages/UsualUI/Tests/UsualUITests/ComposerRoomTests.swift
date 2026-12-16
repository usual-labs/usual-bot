#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// Each kept conversation on the Mac leaves room for its own chat's message box, though the
    /// kept chats share one box (`leavesRoomForComposer`). Built with the real bars and scroll
    /// view, in a window that isn't on screen.
    ///
    /// These pass on `main` (8b11f5ad), where the app on screen still shows a chat you come back to
    /// with the last chat's room (December 2026). So the fault needs something this leaves out:
    /// the window drawing on screen, or the real message box and its bars. They rule out a switch
    /// on its own, a box that catches up a turn late, a bar over the box, and the kept chats being
    /// hidden. `ComposerRoomLog` is to find the rest.
    @MainActor struct ComposerRoomTests {
        @MainActor @Observable final class Pane {
            var chat: Contact.ID = "forge"
            var kept: [Contact.ID] = ["forge"]
            /// How tall each chat's bars and box are.
            var stacks: [Contact.ID: CGFloat] = ["forge": 132, "atlas": 166, "finch": 60]
            /// Chats with a bar over the box (`showsOverComposer`), which takes less room above it.
            var barred: Set<Contact.ID> = ["forge"]
            @ObservationIgnored let sights = KeptSights()
            /// The chat whose stack the box shows: a turn behind `chat` when `lags`, as a box that
            /// keeps its view across a switch catches up with the next chat's draft.
            var boxOf: Contact.ID = "forge"
            var lags = false

            func show(_ chat: Contact.ID) {
                if !kept.contains(chat) { kept.append(chat) }
                self.chat = chat
                sights.show(chat, of: kept)
                if lags {
                    RunLoop.main.perform { MainActor.assumeIsolated { self.boxOf = chat } }
                } else {
                    boxOf = chat
                }
            }
        }

        /// The room each conversation last had under it.
        @MainActor final class Seen {
            var room: [Contact.ID: CGFloat] = [:]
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

        /// A kept conversation: like `KeptTranscript`, equal while it shows the same chat, so a
        /// switch doesn't build it again.
        struct Conversation: View, @MainActor Equatable {
            let chat: Contact.ID
            let seen: Seen
            let sight: ConversationSight

            var body: some View {
                ConversationScroll {
                    ForEach(0..<40, id: \.self) { Text(verbatim: "\(chat) \($0)") }
                    ScrollFinder { [seen, chat] in seen.scrolls[chat] = $0 }.frame(height: 1)
                }
                .environment(\.conversationSight, sight)
                .onGeometryChange(for: CGFloat.self) {
                    $0.safeAreaInsets.bottom
                } action: { [seen, chat] in
                    seen.room[chat] = $0
                }
                .leavesRoomForComposer(of: chat)
            }

            static func == (lhs: Self, rhs: Self) -> Bool { lhs.chat == rhs.chat && lhs.sight === rhs.sight }
        }

        struct Window: View {
            let pane: Pane
            let seen: Seen

            var body: some View {
                ZStack {
                    ForEach(pane.kept, id: \.self) { chat in
                        Conversation(
                            chat: chat, seen: seen, sight: pane.sights.sight(of: chat, shown: chat == pane.chat)
                        ).equatable()
                    }
                }
                .chatBars(chat: pane.chat) {
                    Text(verbatim: pane.chat)
                } bottom: {
                    if pane.barred.contains(pane.boxOf) {
                        Color.gray.frame(height: pane.stacks[pane.boxOf] ?? 0).showsOverComposer()
                    } else {
                        Color.gray.frame(height: pane.stacks[pane.boxOf] ?? 0)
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
            return (pane.stacks[chat] ?? 0) + top + ThreadPane.composerBottomMargin
                + ComposerFloor.clearance
        }

        /// How far the newest message ends above the room the conversation leaves for the box.
        private func gapBelowNewest(_ chat: Contact.ID) -> CGFloat? {
            guard let scroll = seen.scrolls[chat], let document = scroll.documentView else { return nil }
            return (scroll.contentView.bounds.maxY - scroll.contentInsets.bottom) - document.frame.maxY
        }

        @Test func aChatOpenedForTheFirstTimeLeavesRoomForItsOwnBox() {
            #expect(seen.room["forge"] == room(for: "forge"))
            pane.show("atlas")
            settle()
            #expect(seen.room["atlas"] == room(for: "atlas"))
        }

        /// The owner came back to a chat and found the last chat's room under it.
        @Test(arguments: [false, true]) func goingBackAndForthEachChatKeepsItsOwnRoom(lags: Bool) {
            pane.lags = lags
            pane.show("atlas")
            settle()
            for chat in ["forge", "atlas", "forge", "finch", "atlas", "forge"] {
                pane.show(chat)
                settle()
                #expect(abs(gapBelowNewest(chat) ?? -1) < 1, "\(chat) at its end")
                for kept in pane.kept {
                    #expect(seen.room[kept] == room(for: kept), "\(kept), after showing \(chat)")
                    #expect(
                        seen.scrolls[kept]?.contentInsets.bottom == room(for: kept),
                        "\(kept)'s scroll view, after showing \(chat)")
                }
            }
        }

        /// A chat's bars change while it's out of sight: it's right as it comes back.
        @Test func aChatWhoseBoxChangedOutOfSightLeavesTheNewRoom() {
            pane.show("atlas")
            settle()
            pane.stacks["forge"] = 200
            pane.show("forge")
            settle()
            #expect(abs(gapBelowNewest("forge") ?? -1) < 1)
            #expect(seen.scrolls["forge"]?.contentInsets.bottom == room(for: "forge"))
            #expect(seen.room["forge"] == room(for: "forge"))
            #expect(seen.room["atlas"] == room(for: "atlas"))
        }
    }
#endif
