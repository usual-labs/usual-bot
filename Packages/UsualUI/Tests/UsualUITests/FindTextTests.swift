import Foundation
import Synchronization
import Testing

@testable import HermesKit
@testable import UsualUI

/// Find counts in what a message draws (`FindText`), so what's counted and what's marked agree.
@MainActor @Suite(.hostedTimeLimit)
struct FindTextTests {
    private func items(_ contents: [TranscriptItem.Content]) -> [TranscriptItem] {
        contents.enumerated().map { TranscriptItem(id: $0.offset, content: $0.element) }
    }

    private func makeFinder(_ items: [TranscriptItem]) -> ChatFinder {
        let finder = ChatFinder()
        finder.show("chat")
        finder.items = { items }
        finder.open()
        return finder
    }

    private func counted(_ query: String, in finder: ChatFinder) async -> [Int] {
        finder.query = query
        finder.queryChanged()
        await finder.searched()
        return finder.matches
    }

    // MARK: The five ways the two read different text

    @Test func yourBubbleIsFoundAsTyped() async {
        let finder = makeFinder(items([.user("run `make test` again")]))
        #expect(await counted("make test again", in: finder).isEmpty)
        #expect(await counted("`make test` again", in: finder) == [0])
    }

    @Test func codeIsFoundAsShown() async {
        let finder = makeFinder(items([.assistant("```python\ndef __init__(self):\n    pass\n```")]))
        #expect(await counted("def init", in: finder).isEmpty)
        #expect(await counted("def __init__", in: finder) == [0])
    }

    @Test func aQuoteOfTwoParagraphsIsTwo() async {
        let finder = makeFinder(items([.assistant("Notes:\n\n> We ship Friday.\n>\n> Then we rest.")]))
        #expect(await counted("friday. then", in: finder).isEmpty)
        #expect(await counted("then we rest", in: finder) == [0])
    }

    @Test func aFileBetweenTwoLinesPartsThem() async {
        let finder = makeFinder(items([.assistant("Here's the chart\nMEDIA:/x.png\nas promised")]))
        #expect(await counted("chart as promised", in: finder).isEmpty)
        #expect(await counted("as promised", in: finder) == [0])
    }

    @Test func italicsAndEscapesAreFoundAsDrawn() async {
        let finder = makeFinder(
            items([.assistant("This is *not* what we shipped"), .assistant("Use \\*stars\\* here")]))
        #expect(await counted("is not what", in: finder) == [0])
        #expect(await counted("*stars* here", in: finder) == [1])
    }

    @Test func aPhraseAcrossTwoTableCellsIsntFound() async {
        let finder = makeFinder(items([.assistant("| Name | Size |\n|---|---|\n| milk | large |")]))
        #expect(await counted("milk large", in: finder).isEmpty)
        #expect(await counted("name size", in: finder).isEmpty)
        #expect(await counted("milk · large", in: finder).isEmpty)
        #expect(await counted("large", in: finder) == [0])
    }

    @Test func whatYouQuotedIsNotFoundInYourMessage() async {
        let finder = makeFinder(
            items([
                .assistant("The invoice run is on Tuesday."),
                .user("> Ledger: The invoice run is on Tuesday.\n\nMove it to Wednesday"),
            ]))
        #expect(await counted("on tuesday", in: finder) == [0])
        #expect(await counted("to wednesday", in: finder) == [1])
    }

    // MARK: Cost

    @Test func findParsesEachReplyOnceOffTheMainThreadAndTypingParsesNothing() async {
        let count = 600
        let id = UUID().uuidString
        var chat = items((0..<count).map { .assistant("Reply \($0) of \(id) about the **plan**") })
        let finder = makeFinder(chat)
        finder.items = { chat }
        #expect(await counted("the plan", in: finder).count == count)
        #expect(await finder.messagesRead().all == count)
        // Each keystroke after the first search reads nothing.
        #expect(await counted("about the pl", in: finder).count == count)
        #expect(await counted("reply 12 of", in: finder) == [12])
        #expect(await finder.messagesRead().all == count)
        // A new reply is the only one read again.
        chat.append(TranscriptItem(id: count, content: .assistant("One more \(id) about the plan")))
        finder.itemsChanged()
        await finder.searched()
        #expect(await finder.messagesRead().all == count + 1)
        // None of it on the main thread.
        #expect(await finder.messagesRead().onMain == 0)
    }

    @Test func aRowIsToldOnlyWhenItsOwnMarkChanges() async {
        let chat = items([
            .assistant("ship the beta"), .assistant("nothing here"), .assistant("ship the beta again"),
        ])
        let finder = makeFinder(chat)
        // Rows read their marks as they're built.
        _ = (0..<3).map { finder.highlight(of: $0) }
        final class Told: Sendable { let items = Mutex<Set<Int>>([]) }
        let told = Told()
        func watch() {
            for item in 0..<3 {
                withObservationTracking {
                    _ = finder.highlight(of: item)
                    _ = finder.mark(of: item)
                } onChange: {
                    told.items.withLock { _ = $0.insert(item) }
                }
            }
        }
        watch()
        _ = await counted("ship the", in: finder)
        #expect(told.items.withLock { $0 } == [0, 2])
        told.items.withLock { $0 = [] }
        watch()
        // Another query that finds the same messages tells them (their marks' words change),
        // and never the message in between.
        _ = await counted("the beta", in: finder)
        #expect(!told.items.withLock { $0 }.contains(1))
        told.items.withLock { $0 = [] }
        watch()
        // Stepping tells the two whose strength changes. The first Return shows the newest match,
        // as typing was about to; the next steps.
        finder.step(by: 1)
        told.items.withLock { $0 = [] }
        watch()
        finder.step(by: 1)
        #expect(told.items.withLock { $0 } == [0, 2])
        told.items.withLock { $0 = [] }
        watch()
        finder.close()
        #expect(told.items.withLock { $0 } == [0, 2])
    }

    @Test func aNewerQueryWinsAndTheBarSaysItsSearching() async {
        let finder = makeFinder(items((0..<300).map { .assistant("Note \($0) on the plan") }))
        finder.query = "note 7 on"
        finder.queryChanged()
        // The chat hasn't been read yet.
        #expect(finder.countText == "Searching…")
        finder.query = "note 12 on"
        finder.queryChanged()
        await finder.searched()
        #expect(finder.matches == [12])
        #expect(finder.highlight(of: 12)?.query == "note 12 on")
        #expect(finder.highlight(of: 7) == nil)
        #expect(finder.countText == "1 of 1")
        // Read now: the next query doesn't say it's searching.
        finder.query = "note 3 on"
        finder.queryChanged()
        #expect(finder.countText != "Searching…")
        await finder.searched()
    }

    @Test func aParagraphWithMathsIsFoundByItsWords() async {
        let text = "We use reciprocal rank fusion, so $r$ is a page's rank in list $i$ and nothing else."
        let finder = makeFinder(items([.assistant(text)]))
        #expect(await counted("reciprocal rank fusion", in: finder) == [0])
        #expect(await counted("a page's rank in list", in: finder) == [0])
        // A phrase through a formula isn't, as it can't be marked there.
        #expect(await counted("so r is", in: finder).isEmpty)
        let html = MathText.html(paragraph: text, find: ("rank in list", "S"))
        #expect(html.contains("<mark style=\"S\">rank in list</mark>"))
        #expect(MathText.html(paragraph: text) == MathText.html(paragraph: text, find: nil))
    }

    @Test func routineResultsAndBackgroundTasksAreFoundAsShown() async {
        let long = (1...30).map { "Line \($0) of the batch report" }.joined(separator: "\n")
        let finder = makeFinder(
            items([
                .routine(name: "Deck", output: "Deck batch 6 is merged."),
                .background(task: "build", result: "The **build** passed on the second try."),
                .routine(name: "Report", output: long),
            ]))
        #expect(await counted("deck batch 6 is merged", in: finder) == [0])
        #expect(await counted("build passed on", in: finder) == [1])
        // A long result shows its start: what's under Show All isn't counted.
        #expect(await counted("line 2 of the", in: finder) == [2])
        #expect(await counted("line 29 of the", in: finder).isEmpty)
    }

    @Test func turningRoutineResultsOffWithTheBarOpenStopsCountingThem() async throws {
        let settings = try #require(UserDefaults(suiteName: "FindTextTests.routines.\(UUID())"))
        let finder = makeFinder(items([.routine(name: "Deck", output: "Deck batch 6 is merged.")]))
        finder.settings = settings
        #expect(await counted("batch 6 is", in: finder) == [0])
        // Folded, the routine draws nothing Find marks, so it isn't counted.
        settings.set(false, forKey: AppPreferences.showRoutineResultsKey)
        finder.itemsChanged()
        await finder.searched()
        #expect(finder.matches.isEmpty)
        settings.set(true, forKey: AppPreferences.showRoutineResultsKey)
        finder.itemsChanged()
        await finder.searched()
        #expect(finder.matches == [0])
    }

    // MARK: Typing builds no rows

    @Test func typingShowsOnlyAMatchWhoseRowIsBuiltAndReturnGoesToTheOther() async throws {
        let finder = makeFinder(items((0..<40).map { .assistant("Note \($0) on the plan") }))
        // The newest page is built, as a chat opens.
        for item in (40 - TranscriptWindow.first)..<40 { finder.row(item, in: nil, shown: true) }
        #expect(await counted("note 3 on", in: finder) == [3])
        // sleep-ok: past the 300 ms a built match waits, to see nothing is asked for
        try await Task.sleep(for: .milliseconds(450))
        // Far up: the count says so, and nothing asks for rows.
        #expect(finder.countText == "1 of 1")
        #expect(finder.jump == nil)
        finder.step(by: 1)
        #expect(finder.jump?.itemID == 3)
        finder.jumpTaken()
        // Built: typing shows it once typing pauses.
        #expect(await counted("note 33 on", in: finder) == [33])
        try await poll("the jump", every: .milliseconds(20)) { finder.jump != nil }
        #expect(finder.jump?.itemID == 33)
    }

    // MARK: Counted if and only if marked

    #if os(macOS)
        /// What the Mac draws for a message, each a text Find marks in, built the way the views
        /// build them: your bubble's words (`UserBubbleContent`), a reply's runs of paragraphs,
        /// headings, list items and quotes in one text view each (`MarkdownView`), code, and each
        /// table on its card (`SplitReply`): a header that sorts as a `Text`, each other cell a
        /// text view.
        private func drawnTexts(_ item: TranscriptItem) -> [Drawn] {
            switch item.content {
            case .user(let text):
                return UserBubbleContent.split(text).parts.compactMap { part in
                    if case .text(let words) = part { .text(RichText.mine(words, size: 15)) } else { nil }
                }
            case .routine(_, let output):
                return output.isEmpty ? [] : reply(ReportPeek.peek(output))
            case .assistant(let text), .member(_, let text), .background(_, let text):
                return reply(text)
            default:
                return []
            }
        }

        /// A reply as the Mac draws it: its parts between tables as `MarkdownView` does, each table
        /// on a card (`TableCard`).
        private func reply(_ text: String) -> [Drawn] {
            var drawn: [Drawn] = []
            var flow: [MarkdownBlock] = []
            func endFlow() {
                if !flow.isEmpty { drawn.append(.text(RichText.reply(flow, size: 15))) }
                flow = []
            }
            for block in MarkdownBlock.parse(text) {
                switch block {
                case .paragraph, .heading, .listItem, .quote:
                    flow.append(block)
                case .code(let language, let code):
                    endFlow()
                    if language?.lowercased() != "mermaid" {
                        drawn.append(.text(RichText.string(for: .code(code, size: 13))))
                    }
                case .table(let table):
                    endFlow()
                    // The card's headers sort, so they're buttons with a `Text`, marked over
                    // their plain words (`FindHighlight.marked`).
                    for cell in table.header {
                        drawn.append(.text(NSAttributedString(string: String(cell.characters))))
                    }
                    for cell in table.rows.joined() {
                        drawn.append(.text(RichText.cell(cell, size: 15, isHeader: false, alignment: .leading)))
                    }
                case .math(let source) where !source.display:
                    endFlow()
                    drawn.append(.maths(source.text))
                default:
                    endFlow()
                }
            }
            endFlow()
            return drawn
        }

        /// Something the Mac draws with words Find marks: a text view's text, or a paragraph with
        /// maths in it set in a web page. Sendable as only read once built, so the check runs off
        /// the main actor.
        private enum Drawn: @unchecked Sendable {
            case text(NSAttributedString)
            case maths(String)

            /// Its words, as a reader sees them.
            var words: String {
                switch self {
                case .text(let text): text.string
                case .maths(let markdown): Self.pageWords(MathText.html(paragraph: markdown))
                }
            }

            /// What's marked in it for `query`.
            /// Each mark's words as written, and whether it's a whole link shown short.
            func marks(_ query: String) -> [(words: String, isLink: Bool)] {
                switch self {
                case .text(let text):
                    return FindHighlight(query: query, isCurrent: true).ranges(in: text).map { range in
                        // Words a link keeps are marked as they read; an address shown short, whole.
                        let shown = (text.string as NSString).substring(with: range)
                        return shown.hasPrefix("\u{FFFC}")
                            ? (WrittenText.words(of: text, in: range), true) : (shown, false)
                    }
                case .maths(let markdown):
                    let html = MathText.html(paragraph: markdown, find: (query, "M"))
                    return html.matches(of: /<mark style="M">(.*?)<\/mark>/).map {
                        (Self.pageWords(String($0.output.1)), false)
                    }
                }
            }

            /// A page's HTML as words: formulas and tags out, entities back.
            static func pageWords(_ html: String) -> String {
                html.replacing(/<span class="m"[^>]*>.*?<\/span>/, with: " ").replacing(/<br>/, with: "\n")
                    .replacing(/<[^>]+>/, with: "").replacingOccurrences(of: "&lt;", with: "<")
                    .replacingOccurrences(of: "&gt;", with: ">").replacingOccurrences(of: "&quot;", with: "\"")
                    .replacingOccurrences(of: "&amp;", with: "&")
            }
        }

        /// The words of a mark or a phrase, folded, one space apart.
        private nonisolated static func words(_ text: String) -> String {
            MessageSearch.fold(text).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        }

        private static let madeUp: [TranscriptItem.Content] = [
            .assistant("We ship the beta on Friday."),
            .assistant("Then **ship the** beta build"),
            .assistant("This is *not* what we shipped, and _really_ not"),
            .assistant("Run `make test` again before lunch"),
            .assistant("Read [the staging notes](https://hermes.example.com) first"),
            .assistant("- buy milk\n- buy bread\n\n1. first step\n2. second step"),
            .assistant("Notes:\n\n> We ship Friday.\n>\n> Then we rest."),
            .assistant("| Name | Size |\n|---|---|\n| milk | large |"),
            .assistant("```python\ndef __init__(self):\n    pass\n```"),
            .user("run `make test` again"),
            .user("ends here\n\nthe second line"),
            .assistant("Here's the chart\nMEDIA:/x.png\nas promised"),
            .assistant("🚀 Launch is go for Friday, 👨‍👩‍👧 family plan ready"),
            .member(id: "atlas", text: "جلسه‌ی فردا ساعت ده است"),
            .assistant("Use \\*stars\\* here"),
            .assistant("# Plan\nShip it\n\nA line\nthat wraps"),
            .assistant("We use reciprocal rank fusion, so $r$ is a page's rank in list $i$ and nothing else."),
            .assistant("Straße und Grüße an alle, die ﬁle ist da"),
            .assistant("👍🏽 yes, and 👍 yes"),
            .routine(name: "Deck", output: "Deck batch 6 is merged."),
            .background(task: "build", result: "The **build** passed on the second try."),
        ]

        private nonisolated static let phrases = [
            "is not what", "really not", "make test again", "`make test` again", "def init", "def __init__",
            "friday. then", "then we rest", "chart as promised", "as promised", "here the second", "milk large",
            "name size", "ship the beta", "the staging notes", "buy milk buy", "1. first", "• buy", "first step",
            "launch is go", "🚀 launch", "family plan", "فردا ساعت", "*stars* here", "stars here", "plan ship",
            "line that wraps", "reciprocal rank fusion", "a page's rank in list", "so r is", "se", "se an alle",
            "il", "straße", "grüße an alle", "👍 yes", "👍🏽 yes", "deck batch 6 is merged", "build passed on",
        ]

        /// Phrases from what's drawn: a message's first words, its last, and the last word of
        /// one text with the first of the next, which Find mustn't count unless it can mark it.
        private nonisolated static func phrases(from drawn: [[Drawn]]) -> [String] {
            drawn.flatMap { texts -> [String] in
                let words = texts.map { $0.words.split(whereSeparator: \.isWhitespace).map(String.init) }
                var found: [String] = []
                if let first = words.first(where: { !$0.isEmpty }) {
                    found.append(first.prefix(3).joined(separator: " "))
                }
                if let last = words.last(where: { !$0.isEmpty }) {
                    found.append(last.suffix(2).joined(separator: " "))
                }
                for (one, next) in zip(words, words.dropFirst()) {
                    if let end = one.last, let start = next.first { found.append("\(end) \(start)") }
                }
                return found
            }
            .filter { $0.trimmingCharacters(in: .whitespaces).count >= MessageSearch.minimumLength }
        }

        /// Drawn on the main actor, which `RichText` needs, and checked off it, a chat a task,
        /// asking the index `ChatFinder` asks: on CI the main actor is busy with the other tests,
        /// and the finder's two hops back to it per query took this test 300 s there.
        @Test func aMessageIsCountedExactlyWhenAMarkLandsInIt() async {
            let model = AppModel.demo()
            let chats =
                (model.threads.values.map(\.state.items) + model.rooms.values.map(\.state.items)
                + [items(Self.madeUp)]).filter { !$0.isEmpty }
            let drawn = chats.map { chat in Dictionary(uniqueKeysWithValues: chat.map { ($0.id, drawnTexts($0)) }) }
            let results = await withTaskGroup(of: Checked.self) { group in
                for (chat, drawn) in zip(chats, drawn) {
                    group.addTask { await Self.check(chat, drawn: drawn) }
                }
                var results: [Checked] = []
                for await result in group { results.append(result) }
                return results
            }
            let mismatches = results.flatMap(\.mismatches)
            // The count, not the list: a broken Find would print thousands.
            #expect(
                mismatches.count == 0,
                "\(mismatches.count) mismatches, the first:\n\(mismatches.prefix(20).joined(separator: "\n"))")
            let checked = results.map(\.checked).reduce(0, +)
            #expect(checked > 50_000)
            // A Find that counts and marks nothing would pass the rest.
            #expect(results.map(\.counted).reduce(0, +) > 1_000)
        }

        private struct Checked: Sendable {
            var checked = 0
            var counted = 0
            var mismatches: [String] = []
        }

        /// Every query, against every message of `chat`: counted (by the index `ChatFinder` asks)
        /// exactly when marked, and each mark the query's words.
        private nonisolated static func check(_ chat: [TranscriptItem], drawn: [Int: [Drawn]]) async -> Checked {
            var result = Checked()
            let index = FindIndex()
            // Phrases from 20 messages spread through the chat, each checked against all of it.
            let sampled = stride(from: 0, to: chat.count, by: max(chat.count / 20, 1)).map { chat[$0] }
            let queries = Set(phrases + phrases(from: sampled.compactMap { drawn[$0.id] }))
            for query in queries.sorted() {
                let found = Set(await index.matches(query, in: chat, drawing: FindText.Drawing()))
                result.counted += found.count
                for item in chat {
                    let marks = (drawn[item.id] ?? []).flatMap { $0.marks(query) }
                    if found.contains(item.id) != !marks.isEmpty {
                        result.mismatches.append(
                            "\"\(query)\" in \(item.content): counted \(found.contains(item.id)), marks \(marks)")
                    }
                    // A match in a link shown short marks the whole link, whose written words hold it.
                    for mark in marks
                    where mark.isLink ? !words(mark.words).contains(words(query)) : words(mark.words) != words(query) {
                        result.mismatches.append("\"\(query)\" marked as \"\(mark.words)\"")
                    }
                    result.checked += 1
                }
            }
            return result
        }
    #endif
}
