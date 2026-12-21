import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// Find counts in what a message draws (`FindText`), so what's counted and what's marked agree.
@MainActor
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

    private func counted(_ query: String, in finder: ChatFinder) -> [Int] {
        finder.query = query
        finder.queryChanged()
        return finder.matches
    }

    // MARK: The five ways the two read different text

    @Test func yourBubbleIsFoundAsTyped() {
        let finder = makeFinder(items([.user("run `make test` again")]))
        #expect(counted("make test again", in: finder).isEmpty)
        #expect(counted("`make test` again", in: finder) == [0])
    }

    @Test func codeIsFoundAsShown() {
        let finder = makeFinder(items([.assistant("```python\ndef __init__(self):\n    pass\n```")]))
        #expect(counted("def init", in: finder).isEmpty)
        #expect(counted("def __init__", in: finder) == [0])
    }

    @Test func aQuoteOfTwoParagraphsIsTwo() {
        let finder = makeFinder(items([.assistant("Notes:\n\n> We ship Friday.\n>\n> Then we rest.")]))
        #expect(counted("friday. then", in: finder).isEmpty)
        #expect(counted("then we rest", in: finder) == [0])
    }

    @Test func aFileBetweenTwoLinesPartsThem() {
        let finder = makeFinder(items([.assistant("Here's the chart\nMEDIA:/x.png\nas promised")]))
        #expect(counted("chart as promised", in: finder).isEmpty)
        #expect(counted("as promised", in: finder) == [0])
    }

    @Test func italicsAndEscapesAreFoundAsDrawn() {
        let finder = makeFinder(
            items([.assistant("This is *not* what we shipped"), .assistant("Use \\*stars\\* here")]))
        #expect(counted("is not what", in: finder) == [0])
        #expect(counted("*stars* here", in: finder) == [1])
    }

    @Test func aPhraseAcrossTwoTableCellsIsntFound() {
        let finder = makeFinder(items([.assistant("| Name | Size |\n|---|---|\n| milk | large |")]))
        #expect(counted("milk large", in: finder).isEmpty)
        #expect(counted("name size", in: finder).isEmpty)
        #expect(counted("milk · large", in: finder).isEmpty)
        #expect(counted("large", in: finder) == [0])
    }

    @Test func whatYouQuotedIsNotFoundInYourMessage() {
        let finder = makeFinder(
            items([
                .assistant("The invoice run is on Tuesday."),
                .user("> Ledger: The invoice run is on Tuesday.\n\nMove it to Wednesday"),
            ]))
        #expect(counted("on tuesday", in: finder) == [0])
        #expect(counted("to wednesday", in: finder) == [1])
    }

    // MARK: Cost

    @Test func eachReplyIsParsedOnceAndTypingParsesNothing() {
        // More than `MarkdownBlock.blocks` remembers, so a second read would parse again.
        let count = 600
        let id = UUID().uuidString
        var chat = items((0..<count).map { .assistant("Reply \($0) of \(id) about the **plan**") })
        let finder = makeFinder(chat)
        finder.items = { chat }
        let before = MarkdownBlock.parses
        #expect(counted("the plan", in: finder).count == count)
        #expect(MarkdownBlock.parses - before == count)
        #expect(counted("about the pl", in: finder).count == count)
        #expect(counted("reply 12 of", in: finder) == [12])
        #expect(MarkdownBlock.parses - before == count)
        // A new reply is the only one read again.
        chat.append(TranscriptItem(id: count, content: .assistant("One more \(id) about the plan")))
        finder.itemsChanged()
        #expect(MarkdownBlock.parses - before == count + 1)
    }

    // MARK: Counted if and only if marked

    #if os(macOS)
        /// What the Mac draws for a message, each a text Find marks in, built the way the views
        /// build them: your bubble's words (`UserBubbleContent`), a reply's runs of paragraphs,
        /// headings, list items and quotes in one text view each (`MarkdownView`), code and each
        /// table cell.
        private func drawnTexts(_ item: TranscriptItem) -> [NSAttributedString] {
            switch item.content {
            case .user(let text):
                let (withQuote, attachments) = AttachmentRef.split(text)
                let spoken =
                    attachments.contains { VoiceNote.isVoiceNote($0.path) }
                    ? VoiceNote.split(withQuote).text : withQuote
                return QuotedMessage.parts(spoken).compactMap { part in
                    if case .text(let words) = part { RichText.mine(words, size: 15) } else { nil }
                }
            case .assistant(let text), .member(_, let text):
                var drawn: [NSAttributedString] = []
                var flow: [MarkdownBlock] = []
                func endFlow() {
                    if !flow.isEmpty { drawn.append(RichText.reply(flow, size: 15)) }
                    flow = []
                }
                for block in MarkdownBlock.parse(text) {
                    switch block {
                    case .paragraph, .heading, .listItem, .quote:
                        flow.append(block)
                    case .code(let language, let code):
                        endFlow()
                        if language?.lowercased() != "mermaid" {
                            drawn.append(RichText.string(for: .code(code, size: 13)))
                        }
                    case .table(let table):
                        endFlow()
                        for cell in table.header + table.rows.joined() {
                            drawn.append(RichText.cell(cell, size: 15, isHeader: false, alignment: .leading))
                        }
                    default:
                        endFlow()
                    }
                }
                endFlow()
                return drawn
            default:
                return []
            }
        }

        /// The words of a mark or a phrase, folded, one space apart.
        private func words(_ text: String) -> String {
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
        ]

        private static let phrases = [
            "is not what", "really not", "make test again", "`make test` again", "def init", "def __init__",
            "friday. then", "then we rest", "chart as promised", "as promised", "here the second", "milk large",
            "name size", "ship the beta", "the staging notes", "buy milk buy", "1. first", "• buy", "first step",
            "launch is go", "🚀 launch", "family plan", "فردا ساعت", "*stars* here", "stars here", "plan ship",
            "line that wraps",
        ]

        /// Phrases from what's drawn: a message's first words, its last, and the last word of
        /// one text with the first of the next, which Find mustn't count unless it can mark it.
        private func phrases(from drawn: [[NSAttributedString]]) -> [String] {
            drawn.flatMap { texts -> [String] in
                let words = texts.map { $0.string.split(whereSeparator: \.isWhitespace).map(String.init) }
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

        @Test func aMessageIsCountedExactlyWhenAMarkLandsInIt() {
            let model = AppModel.demo()
            let chats =
                model.threads.values.map(\.state.items) + model.rooms.values.map(\.state.items)
                + [items(Self.madeUp)]
            var checked = 0
            for chat in chats where !chat.isEmpty {
                let finder = makeFinder(chat)
                let drawn = Dictionary(uniqueKeysWithValues: chat.map { ($0.id, drawnTexts($0)) })
                // Phrases from 20 messages spread through the chat, each checked against all of it.
                let sampled = stride(from: 0, to: chat.count, by: max(chat.count / 20, 1)).map { chat[$0] }
                let queries = Set(Self.phrases + phrases(from: sampled.compactMap { drawn[$0.id] }))
                for query in queries.sorted() {
                    let found = Set(counted(query, in: finder))
                    let highlight = FindHighlight(query: query, isCurrent: true)
                    for item in chat {
                        let marks = (drawn[item.id] ?? []).flatMap { text in
                            highlight.ranges(in: text).map { (text.string as NSString).substring(with: $0) }
                        }
                        #expect(
                            found.contains(item.id) == !marks.isEmpty,
                            "\"\(query)\" in \(item.content): counted \(found.contains(item.id)), marks \(marks)")
                        for mark in marks {
                            #expect(words(mark) == words(query), "\"\(query)\" marked as \"\(mark)\"")
                        }
                        checked += 1
                    }
                }
            }
            #expect(checked > 50_000)
        }
    #endif
}
