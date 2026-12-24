#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A chat at the largest accessibility text size (`.accessibility5`), as an iPhone shows it: no
    /// message row and no card is wider than the column it's in, a card's words don't stand in
    /// columns a word wide, and the side question's card holds its text whole.
    ///
    /// The Mac's `.accessibility5` grows text 1.5 times (`Zoom.factor`); an iPhone's about 3.2 times
    /// (body 17 → 53 pt, caption 12 → 40 pt). So an iPhone 390 pt wide holds at that size what
    /// `phone` holds here, and each test runs at that width and at 390 pt.
    @MainActor @Suite(.serialized) struct LargestTextTests {
        nonisolated static let phone: CGFloat = (390 * 1.5 / 3.2).rounded()
        nonisolated static let widths: [CGFloat] = [phone, 390]
        /// iPhone's margins (`ThreadPane`): the conversation's and the message box's.
        static let contentMargin: CGFloat = 16
        static let composerMargin: CGFloat = 12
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
        /// window's top, as the probes' are (AppKit's go up from its bottom).
        @discardableResult
        static func layOut(
            _ view: some View, width: CGFloat, frames: Frames? = nil, store: UserDefaults? = nil
        ) -> [(label: String, frame: CGRect)] {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: Self.height), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let defaults = store ?? UserDefaults(suiteName: "LargestTextTests")!
            window.contentView = NSHostingView(
                rootView:
                    view
                    .frame(width: width)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .coordinateSpace(.named("pane"))
                    .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: size))
                    .environment(\.windowZoom, size)
                    .environment(\.accessibilityEnabled, true)
                    .dynamicTypeSize(size)
                    .font(Zoom.defaultFont(size))
                    .defaultAppStorage(defaults))
            var turns = 0
            var still = 0
            var seen = frames?.changes ?? 0
            while turns < 8 || (frames != nil && still < 4 && turns < 400) {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                turns += 1
                let now = frames?.changes ?? 0
                still = now == seen ? still + 1 : 0
                seen = now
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
        @Test func aRowThatCantWrapLeavesTheOthersTheScreensWidth() throws {
            for accessibility in [true, false] {
                let frames = Frames()
                let stack = OfferedWidthStack.rows(accessibility: accessibility, spacing: 12)
                Self.layOut(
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

        /// A reply naming a file on the gateway shows the file as a tile, and the tile wraps its
        /// name rather than run past the reply's edge (Atlas's plan, in the demo).
        @Test(arguments: widths) func aFileInAReplyIsNoWiderThanTheScreen(width: CGFloat) throws {
            let frames = Frames()
            let text = "Done. The plan is in `/home/hermes/.hermes/profiles/atlas/docs/search/turbopuffer-trial.md`."
            let elements = Self.layOut(
                AgentBubble { MarkdownView(text) }
                    .modifier(Probe(name: "bubble", frames: frames))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Self.contentMargin),
                width: width, frames: frames)
            let bubble = try #require(frames["bubble"])
            #expect(bubble.maxX <= width - Self.contentMargin + 0.5, "\(bubble)")
            Self.expectInside(elements.filter { $0.label.hasPrefix("File") }, width: width, "the file")
        }

        /// A room's files, as the demo room shows the two you sent.
        @Test(arguments: widths) func aRoomsFilesAreNoWiderThanTheScreen(width: CGFloat) throws {
            let model = AppModel.demo()
            let contact = try #require(model.contacts.first { model.room(for: $0) != nil })
            let room = try #require(model.room(for: contact))
            let files = try #require(room.state.files.values.first { $0.count > 1 })
            let elements = Self.layOut(
                RoomFilesRow(files: files, room: room, isMine: true).padding(.horizontal, Self.contentMargin),
                width: width)
            Self.expectInside(elements, width: width - Self.contentMargin, "a room's files")
        }

        /// A message the gateway turned down (Atlas's, in the demo): the reason and Retry, Edit and
        /// Delete stay on the screen.
        @Test(arguments: widths) func aMessageNotSentKeepsItsReasonAndActionsOnTheScreen(width: CGFloat) throws {
            let model = AppModel.demo()
            let thread = model.thread(for: try #require(model.contacts.first { $0.id == "atlas" }))
            let elements = Self.layOut(
                OutboxBubbles(thread: thread, messages: thread.outbox).padding(.horizontal, Self.contentMargin),
                width: width)
            #expect(elements.contains { $0.label == "Delete" })
            Self.expectInside(elements, width: width - Self.contentMargin, "a message not sent")
        }

        // MARK: The cards

        /// The cards that wait for you in the chat, from the demo: Forge's approval, Scribe's
        /// question and its ask to connect an app.
        @Test(arguments: widths) func theCardsInTheChatAreNoWiderThanTheScreen(width: CGFloat) throws {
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
                let elements = Self.layOut(card.padding(.horizontal, Self.contentMargin), width: width)
                Self.expectInside(elements, width: width - Self.contentMargin, name)
            }
        }

        private func warning() throws -> PlanLimitWarning {
            let provider = ModelProvider(
                slug: "anthropic", name: "Anthropic", models: ["claude-sonnet-5-5"],
                limits: [PlanLimit(label: "Current week", usedPercent: 92, resetsAt: .now + 3 * 86_400)])
            return try #require(PlanLimitWarning(provider: provider, model: "claude-sonnet-5-5"))
        }

        /// The limit notice over the message box: Switch Model goes under its words, which then
        /// have the strip's width, and nothing runs past it.
        @Test(arguments: widths) func theLimitNoticeStacksItsButtonUnderItsWords(width: CGFloat) throws {
            let warning = try warning()
            let store = UserDefaults(suiteName: "LargestTextTests-\(UUID().uuidString)")!
            let switching = PlanLimitNotice.Switching(
                thread: ChatThread.sample("forge", state: ThreadState(history: [], running: false)),
                agentName: "Forge", isOpen: .constant(false))
            let notice = PlanLimitNotice(
                warning: warning, text: warning.chatText(agentName: "Forge", switchable: true), switching: switching)
            let elements = Self.layOut(
                notice.padding(.horizontal, Self.composerMargin), width: width, store: store)
            Self.expectInside(elements, width: width - Self.composerMargin, "the limit notice")
            let words = try #require(elements.first { $0.label.hasPrefix("You've used") })
            let button = try #require(elements.first { $0.label == "Switch Model" })
            #expect(button.frame.minY >= words.frame.maxY - 0.5, "\(words.frame) \(button.frame)")
        }

        // MARK: The side question

        private static let answer = String(
            repeating: "About 40,000 pages, re-indexed nightly. Turbopuffer stores them for about $6 a month. ",
            count: 3)

        private func card(room: CGFloat? = nil, frames: Frames) -> some View {
            SideQuestionCard(
                question: SideQuestion(
                    id: "q", question: "How many pages does docs search hold today?",
                    answer: .answered(Self.answer)),
                room: room
            ) {}
            .modifier(Probe(name: "card", frames: frames))
            .padding(.horizontal, Self.composerMargin)
        }

        /// The label over the question, not beside it in a column a word wide; the whole answer
        /// inside the card, which grows to hold it when nothing caps it.
        @Test(arguments: widths) func theSideQuestionStacksAndHoldsItsAnswer(width: CGFloat) throws {
            let frames = Frames()
            let elements = Self.layOut(card(frames: frames), width: width, frames: frames)
            Self.expectInside(elements, width: width - Self.composerMargin, "the side question")
            let card = try #require(frames["card"])
            // No more lines than the label has words: beside the question it broke inside them
            // ("Side / questi / on"). (The Mac's accessibility leaves out text in a scroll view,
            // so the question itself isn't found to measure.)
            let label = try #require(elements.first { $0.label == "Side question" })
            let line = NSHostingView(
                rootView: Text("Side question").scaledFont(size: 12, weight: .semibold).fixedSize()
                    .dynamicTypeSize(Self.size)
            ).fittingSize.height
            #expect(label.frame.height <= 2 * line + 0.5, "\(label.frame), \(line) a line")
            let answer = try #require(elements.first { $0.label.hasPrefix("About 40,000") })
            #expect(answer.frame.minY >= label.frame.maxY - 0.5, "\(label.frame) \(answer.frame)")
            #expect(answer.frame.maxY <= card.maxY + 0.5, "\(answer.frame) in \(card)")
        }

        /// Capped (`Composer`'s share of the screen), the card keeps to it.
        @Test(arguments: widths) func aCappedSideQuestionKeepsToItsRoom(width: CGFloat) throws {
            let frames = Frames()
            Self.layOut(card(room: 260, frames: frames), width: width, frames: frames)
            let card = try #require(frames["card"])
            #expect(card.height <= 260.5, "\(card)")
            #expect(card.height > 200, "\(card)")
        }

        /// The part that scrolls is the question and as many of the answer's lines as fit whole.
        @Test func theSideQuestionScrollsInWholeLines() {
            // 100 − 40 − 8 = 52 for the answer: one 30 pt line and its 5 pt gap leave 17, short of
            // another; two would take 65.
            #expect(
                SideQuestionCard.viewport(
                    room: 100, question: 40, questionLine: 20, answerLine: 30, answerSpacing: 5, gap: 8) == 78)
            let four = SideQuestionCard.viewport(
                room: 200, question: 40, questionLine: 20, answerLine: 30, answerSpacing: 5, gap: 8)
            #expect(abs(four - (40 + 8 + 4 * 35 - 5)) < 0.01)
            // Not one of the answer's lines fits: the question's whole lines, at least one.
            #expect(
                SideQuestionCard.viewport(
                    room: 50, question: 60, questionLine: 20, answerLine: 30, answerSpacing: 5, gap: 8) == 40)
            #expect(
                SideQuestionCard.viewport(
                    room: 5, question: 60, questionLine: 20, answerLine: 30, answerSpacing: 5, gap: 8) == 20)
        }

        /// Lines of `Text` are a line's height and their spacing apart, so the card's whole lines
        /// can be worked out from one line it measures (`SideQuestionCard.viewport`).
        @Test func textLinesAreALinesHeightAndTheirSpacingApart() {
            for size in [18.0, 53.0] as [CGFloat] {
                func height(_ text: String) -> CGFloat {
                    NSHostingView(
                        rootView: Text(verbatim: text).font(.system(size: size)).lineSpacing(2.5).fixedSize()
                    ).fittingSize.height
                }
                let one = height("One")
                let three = height("One\nTwo\nThree")
                #expect(abs(three - (3 * one + 2 * 2.5)) < 0.5, "\(size): \(three) for three, \(one) for one")
            }
        }

        // MARK: The call's tray

        /// Squeezed out of the tray's row, the avatar leaves the accessibility tree as well: it
        /// isn't drawn, and its frame lay over the dots beside it.
        @Test func aSqueezedAvatarIsGoneFromVoiceOverToo() {
            func row(width: CGFloat) -> [(label: String, frame: CGRect)] {
                Self.layOut(
                    CallBarRow(roomy: .init(leading: 6, trailing: 6, gap: 12)) {
                        Circle().frame(width: 50, height: 50)
                            .accessibilityElement().accessibilityLabel(Text(verbatim: "Avatar"))
                            .hidesWhenSqueezed().callBarRole(.avatar)
                        Color.blue.frame(idealWidth: 10_000, maxWidth: .infinity, maxHeight: 26)
                            .accessibilityElement().accessibilityLabel(Text(verbatim: "Listening"))
                            .callBarRole(.dots)
                        ForEach(0..<3) { index in
                            Color.gray.frame(width: 50, height: 50)
                                .accessibilityElement().accessibilityLabel(Text(verbatim: "Button \(index)"))
                                .callBarRole(.button)
                        }
                    }
                    .frame(height: 60),
                    width: width)
            }
            // Room for it and the fewest dots: 6 + 50 + 12 + 20 + 12 + 3 × 50 + 2 × 12 + 6 = 280.
            #expect(row(width: 300).contains { $0.label == "Avatar" })
            let squeezed = row(width: 220)
            #expect(!squeezed.contains { $0.label == "Avatar" }, "\(squeezed)")
            #expect(squeezed.contains { $0.label == "Listening" })
        }
    }
#endif
