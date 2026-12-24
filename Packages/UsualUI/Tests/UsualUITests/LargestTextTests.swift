#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A chat at the largest accessibility text size (`.accessibility5`), as an iPhone shows it: one
    /// row that can't wrap leaves the others the column's width, and a file's tile and a message
    /// that wasn't sent keep to it.
    ///
    /// The Mac's `.accessibility5` grows text 1.5 times (`Zoom.factor`); an iPhone's about 3.2 times
    /// (body 17 → 53 pt, caption 12 → 40 pt). So an iPhone 390 pt wide holds at that size what
    /// `phone` holds here, and each test runs at that width and at 390 pt.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct LargestTextTests {
        nonisolated static let phone: CGFloat = (390 * 1.5 / 3.2).rounded()
        nonisolated static let widths: [CGFloat] = [phone, 390]
        /// iPhone's margin around the conversation (`ThreadPane`).
        static let contentMargin: CGFloat = 16
        static let size = DynamicTypeSize.accessibility5
        static let height: CGFloat = 1600

        final class Frames {
            var frames: [String: CGRect] = [:]
            var changes = 0

            subscript(_ name: String) -> CGRect? { frames[name] }
        }

        struct Probe: ViewModifier {
            let name: String
            let frames: Frames

            func body(content: Content) -> some View {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("pane"))
                } action: { [frames] in
                    frames.frames[name] = $0
                    frames.changes += 1
                }
            }
        }

        /// `view` in a window `width` wide at the largest size, laid out until its frames are still;
        /// then what VoiceOver finds in it (`CallTrayTests.elements`), with their frames from the
        /// window's top, as the probes' are (AppKit's go up from its bottom). Its settings are its
        /// own and thrown away after.
        @discardableResult
        static func layOut(
            _ view: some View, width: CGFloat, frames: Frames = Frames()
        ) async throws -> [(label: String, frame: CGRect)] {
            let suite = "LargestTextTests.\(UUID().uuidString)"
            let defaults = try #require(UserDefaults(suiteName: suite))
            defer { defaults.removePersistentDomain(forName: suite) }
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: Self.height), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView:
                    view
                    .frame(width: width)
                    .modifier(Probe(name: "root", frames: frames))
                    .frame(maxHeight: .infinity, alignment: .top)
                    .coordinateSpace(.named("pane"))
                    .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: size))
                    .environment(\.windowZoom, size)
                    .environment(\.accessibilityEnabled, true)
                    .dynamicTypeSize(size)
                    .font(Zoom.defaultFont(size))
                    .defaultAppStorage(defaults))
            // Laid out, and no frame has moved over a few checks: the cards measure their lines
            // and lay out again once.
            var seen = -1
            var still = 0
            try await poll("\(width) pt laid out") {
                window.contentView?.layoutSubtreeIfNeeded()
            } until: {
                still = frames.changes == seen ? still + 1 : 0
                seen = frames.changes
                return frames["root"] != nil && still >= 3
            }
            let elements = (window.contentView.map(CallTrayTests.elements) ?? []).map { element in
                var frame = element.frame
                frame.origin.y = Self.height - element.frame.maxY
                return (element.label, frame)
            }
            window.contentView = nil
            return elements
        }

        /// Every element VoiceOver finds is inside `0...width`.
        static func expectInside(
            _ elements: [(label: String, frame: CGRect)], width: CGFloat, _ what: String,
            sourceLocation: SourceLocation = #_sourceLocation
        ) {
            #expect(!elements.isEmpty, "\(what): nothing found", sourceLocation: sourceLocation)
            for element in elements {
                #expect(
                    element.frame.minX >= -0.5 && element.frame.maxX <= width + 0.5,
                    "\(what) at \(width): \(element.label) at \(element.frame)", sourceLocation: sourceLocation)
            }
        }

        private static let words = String(
            repeating: "A reply long enough to wrap over several lines at a phone's width. ", count: 3)

        // MARK: The conversation's rows

        /// iPhone's rows (`ConversationScroll`): a row that can't wrap runs past the edge alone, and
        /// the message under it keeps to the screen. At the other sizes they're the `VStack` they
        /// were, which that row widens, and centres wider than the screen.
        @Test func aRowThatCantWrapLeavesTheOthersTheScreensWidth() async throws {
            for accessibility in [true, false] {
                let frames = Frames()
                let stack = OfferedWidthStack.rows(accessibility: accessibility, spacing: 12)
                try await Self.layOut(
                    stack {
                        Color.gray.frame(width: 600, height: 20)
                        AgentBubble { Text(verbatim: Self.words) }.modifier(Probe(name: "bubble", frames: frames))
                    },
                    width: 390, frames: frames)
                let bubble = try #require(frames["bubble"])
                let onScreen = bubble.minX >= -0.5 && bubble.maxX <= 390.5
                #expect(onScreen == accessibility, "\(bubble)")
            }
        }

        /// The cards that wait for you in the chat, from the demo, are rows of the column too:
        /// Forge's approval, Scribe's question and its ask to connect an app. Whether or not one
        /// keeps to the screen at this size, the reply under it does.
        @Test(arguments: widths) func aCardLeavesTheReplyUnderItTheScreensWidth(width: CGFloat) async throws {
            let model = AppModel.demo()
            func thread(_ id: String) throws -> ChatThread {
                model.thread(for: try #require(model.contacts.first { $0.id == id }))
            }
            let approval = ApprovalPrompt(
                id: "a1", sessionID: "s", command: "npm run migrate -- --env staging",
                description: "Runs the search index migration on staging", choices: [.once, .session, .always, .deny])
            let scribe = try thread("scribe")
            let question = try #require(scribe.questions.first)
            let connection = try #require(scribe.connection)
            let cards: [(String, AnyView)] = [
                ("approval", AnyView(ApprovalCard(approval: approval, agentName: "Forge") { _ in })),
                ("question", AnyView(QuestionCard(prompt: question, agentName: "Scribe", answer: { _ in }, skip: {}))),
                ("connect", AnyView(ConnectCard(thread: scribe, card: connection, agentName: "Scribe"))),
            ]
            for (name, card) in cards {
                let frames = Frames()
                let stack = OfferedWidthStack.rows(accessibility: true, spacing: 12)
                try await Self.layOut(
                    stack {
                        card.padding(.horizontal, Self.contentMargin)
                        AgentBubble { Text(verbatim: Self.words) }
                            .modifier(Probe(name: "bubble", frames: frames))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, Self.contentMargin)
                    },
                    width: width, frames: frames)
                let bubble = try #require(frames["bubble"])
                #expect(
                    bubble.minX >= Self.contentMargin - 0.5 && bubble.maxX <= width - Self.contentMargin + 0.5,
                    "under the \(name) card at \(width): \(bubble)")
            }
        }

        /// A reply naming a file on the gateway shows the file as a tile, and the tile wraps its
        /// name rather than run past the reply's edge (Atlas's plan, in the demo).
        @Test(arguments: widths) func aFileInAReplyIsNoWiderThanTheScreen(width: CGFloat) async throws {
            let frames = Frames()
            let text = "Done. The plan is in `/home/hermes/.hermes/profiles/atlas/docs/search/turbopuffer-trial.md`."
            let elements = try await Self.layOut(
                AgentBubble { MarkdownView(text) }
                    .modifier(Probe(name: "bubble", frames: frames))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Self.contentMargin),
                width: width, frames: frames)
            let bubble = try #require(frames["bubble"])
            #expect(bubble.maxX <= width - Self.contentMargin + 0.5, "\(bubble)")
            Self.expectInside(elements.filter { $0.label.hasPrefix("File") }, width: width, "the file")
        }

        /// A room's files by name, as the demo room shows the one you sent beside a picture. (The
        /// picture's small copy is 64 pt on iPhone, zoomed on the Mac, and VoiceOver's frame is the
        /// whole of a wide picture, past its tile's.)
        @Test(arguments: widths) func aRoomsFilesAreNoWiderThanTheScreen(width: CGFloat) async throws {
            let model = AppModel.demo()
            let contact = try #require(model.contacts.first { model.room(for: $0) != nil })
            let room = try #require(model.room(for: contact))
            let files = try #require(room.state.files.values.first { $0.count > 1 }).filter { $0.kind != .image }
            try #require(!files.isEmpty)
            let elements = try await Self.layOut(
                RoomFilesRow(files: files, room: room, isMine: true).padding(.horizontal, Self.contentMargin),
                width: width)
            Self.expectInside(elements, width: width - Self.contentMargin, "a room's files")
        }

        /// A message the gateway turned down (Atlas's, in the demo): the reason and Retry, Edit and
        /// Delete stay on the screen.
        @Test(arguments: widths) func aMessageNotSentKeepsItsReasonAndActionsOnTheScreen(width: CGFloat) async throws {
            let model = AppModel.demo()
            let thread = model.thread(for: try #require(model.contacts.first { $0.id == "atlas" }))
            let elements = try await Self.layOut(
                OutboxBubbles(thread: thread, messages: thread.outbox).padding(.horizontal, Self.contentMargin),
                width: width)
            #expect(elements.contains { $0.label == "Delete" })
            Self.expectInside(elements, width: width - Self.contentMargin, "a message not sent")
        }
    }
#endif
