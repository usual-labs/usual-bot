import CoreText
import Foundation
import HermesKit
import SwiftUI

/// A block of a Markdown reply, rendered as its own view.
enum MarkdownBlock: Equatable {
    case paragraph(AttributedString)
    case heading(level: Int, AttributedString)
    /// `marker` is "•" or "3."; `depth` starts at 0.
    case listItem(marker: String, depth: Int, AttributedString)
    case quote(AttributedString)
    case code(language: String?, String)
    case rule
    /// A file on the gateway the agent delivered with a `MEDIA:/path` line, or a Markdown image
    /// with a local path. `voice`: the reply asked for its audio as a voice message.
    case media(path: String, voice: Bool = false)
    /// A Markdown image from the web.
    case image(URL, alt: String)
    case table(MarkdownTable)
    /// An HTML page the agent wrote, run in the message (`::preview{file="…"}`).
    case widget(WidgetDirective)
    /// A formula on its own lines, or a paragraph with formulas in it (`MathText`).
    case math(MathSource)

    /// `parse`, remembered: a chat's views are made again on every change to it (each word of a
    /// reply being written), and parsing every message each time made long chats slow.
    @MainActor static func blocks(of markdown: String) -> [MarkdownBlock] {
        if let blocks = parsed.value(markdown) { return blocks }
        #if DEBUG
            ParseCounts.shared.add(markdown)
        #endif
        let blocks = parse(markdown)
        parsed.keep(blocks, for: markdown)
        return blocks
    }

    @MainActor private static var parsed = RecentCache<String, [MarkdownBlock]>(limit: 500)
    @MainActor static var cacheSizes: (newer: Int, older: Int) { parsed.sizes }

    /// Splits a reply into blocks: `MEDIA:` lines (Hermes's line-level file delivery) become media
    /// blocks, `::preview` lines widgets, and everything between them is Markdown.
    static func parse(_ markdown: String) -> [MarkdownBlock] {
        // "\r\n" is one Character in Swift, so splitting on "\n" alone wouldn't find its lines.
        let markdown = markdown.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        var blocks: [MarkdownBlock] = []
        var pending: [Substring] = []
        var inFence = false
        // Hermes's delivery markers (`[[audio_as_voice]]` from its TTS tool) aren't for reading;
        // the gateway strips them for its messaging platforms too.
        let voice = markdown.contains(voiceMarker)
        func flush() {
            for chunk in pending.isEmpty ? [] : MathText.chunks(pending) {
                switch chunk {
                case .markdown(let lines): blocks += parseMarkdown(keepingLineBreaks(lines))
                case .math(let paragraph): blocks.append(.math(MathSource(text: paragraph, display: false)))
                }
            }
            pending = []
        }
        let lines = markdown.split(separator: "\n", omittingEmptySubsequences: false)
        // Lines a display formula took, which the loop passes over.
        var skipUntil = 0
        for (index, line) in lines.enumerated() where index >= skipUntil {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") { inFence.toggle() }
            if !inFence, let formula = MathText.displayFormula(in: lines, at: index) {
                flush()
                if !formula.tex.isEmpty { blocks.append(.math(MathSource(text: formula.tex, display: true))) }
                skipUntil = formula.end
            } else if !inFence, isDeliveryMarker(trimmed) {
                continue
            } else if !inFence, let widget = WidgetDirective.parse(trimmed) {
                flush()
                // A file that isn't a page shows as the file, as in Hermes's desktop app.
                blocks.append(widget.isPage ? .widget(widget) : .media(path: widget.file))
            } else if !inFence, trimmed.hasPrefix("MEDIA:"),
                let path = mediaPath(trimmed.dropFirst("MEDIA:".count))
            {
                flush()
                blocks.append(.media(path: path, voice: voice))
            } else if !inFence, let path = mediaPath(Substring(trimmed)), filePaths(in: path) == [path] {
                // A line that's only the path to an image or a document: agents outside the
                // desktop app name the files they make that way.
                flush()
                blocks.append(.media(path: path))
            } else {
                pending.append(line)
            }
        }
        flush()
        return blocks
    }

    static let voiceMarker = "[[audio_as_voice]]"

    /// A line that only tells Hermes how to deliver files, which nobody reads.
    static func isDeliveryMarker(_ line: some StringProtocol) -> Bool {
        let line = line.trimmingCharacters(in: .whitespaces)
        return line == voiceMarker || line == "[[as_document]]"
    }

    /// The path in a `MEDIA:` line, unquoted; `nil` when there is none.
    private static func mediaPath(_ value: Substring) -> String? {
        var path = value.trimmingCharacters(in: .whitespaces)
        if let first = path.first, "`\"'".contains(first), path.count > 1, path.last == first {
            path = String(path.dropFirst().dropLast())
        }
        return path.isEmpty ? nil : path
    }

    /// Markdown's own blocks, with no file lines, widgets or maths: what a paragraph with
    /// formulas shows when they can't be typeset.
    static func plainBlocks(_ markdown: String) -> [MarkdownBlock] { parseMarkdown(markdown) }

    /// Splits Markdown into blocks using Foundation's parser. Inline styling (bold, italic, links,
    /// inline code) stays in each block's `AttributedString` as presentation intents, which
    /// `MarkdownView` turns into fonts. A table's cells gather into one block; images become
    /// blocks of their own after their paragraph.
    private static func parseMarkdown(_ markdown: String) -> [MarkdownBlock] {
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .full, failurePolicy: .returnPartiallyParsedIfPossible)
        guard let document = try? AttributedString(markdown: markdown, options: options) else {
            return [.paragraph(AttributedString(markdown))]
        }
        var blocks: [MarkdownBlock] = []
        var lastTable: (id: Int, row: Int?)?
        for (intent, range) in document.runs[\.presentationIntent] {
            let kinds = intent?.components.map(\.kind) ?? []
            let isCode = kinds.contains { if case .codeBlock = $0 { true } else { false } }
            // Addresses typed out bare are links too, except in code.
            let text = isCode ? AttributedString(document[range]) : Links.detect(in: AttributedString(document[range]))
            guard let intent else {
                blocks.append(.paragraph(text))
                continue
            }
            if let cell = tableCell(intent) {
                if lastTable?.id == cell.table, case .table(var table) = blocks.last {
                    table.add(text, row: cell.row, newRow: cell.row != lastTable?.row, column: cell.column)
                    blocks[blocks.count - 1] = .table(table)
                } else {
                    var table = MarkdownTable(cell.columns)
                    table.add(text, row: cell.row, newRow: true, column: cell.column)
                    blocks.append(.table(table))
                }
                lastTable = (cell.table, cell.row)
                continue
            }
            lastTable = nil
            if let language = kinds.lazy.compactMap({ kind -> String?? in
                if case .codeBlock(let hint) = kind { return .some(hint) }
                return nil
            }).first {
                var code = String(text.characters)
                while code.hasSuffix("\n") { code.removeLast() }
                blocks.append(.code(language: language?.nonEmpty, code))
            } else if kinds.contains(.thematicBreak) {
                blocks.append(.rule)
            } else if let level = kinds.lazy.compactMap({ kind -> Int? in
                if case .header(let level) = kind { return level }
                return nil
            }).first {
                blocks.append(.heading(level: level, text))
            } else if let item = listItem(in: intent) {
                blocks.append(.listItem(marker: item.marker, depth: item.depth, text))
                blocks += filePaths(in: String(text.characters)).map { .media(path: $0) }
            } else if kinds.contains(.blockQuote) {
                blocks.append(.quote(text))
            } else {
                let (rest, images) = splitImages(text)
                if !rest.characters.allSatisfy(\.isWhitespace) { blocks.append(.paragraph(rest)) }
                blocks += images
                // Images and documents named in the text show under it.
                blocks += filePaths(in: String(rest.characters)).map { .media(path: $0) }
            }
        }
        return blocks
    }

    /// Absolute paths to images, PDFs and Markdown files in `text`, in order, each once:
    /// `/home/…/chart.png`, `/home/…/plan.md`. Those are what the file viewer opens.
    static func filePaths(in text: String) -> [String] {
        guard let regex = filePathPattern else { return [] }
        var seen: Set<String> = []
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { match in
            guard let range = Range(match.range, in: text) else { return nil }
            let path = String(text[range])
            return seen.insert(path).inserted ? path : nil
        }
    }

    private static let filePathPattern = try? NSRegularExpression(
        pattern: #"(?<![\w.~/:])/(?!/)[^\s`'"<>()\[\]]+\.(?:png|jpe?g|gif|webp|bmp|heic|pdf|md|markdown)\b"#,
        options: .caseInsensitive)

    /// Takes the images out of a paragraph: web images load directly, local paths from the gateway.
    private static func splitImages(_ text: AttributedString) -> (AttributedString, [MarkdownBlock]) {
        var rest = text
        var images: [MarkdownBlock] = []
        for (url, range) in text.runs[\.imageURL].reversed() {
            guard let url else { continue }
            let alt = String(text[range].characters)
            if url.scheme == "http" || url.scheme == "https" {
                images.insert(.image(url, alt: alt), at: 0)
            } else if url.isFileURL || url.scheme == nil, url.path.hasPrefix("/") {
                images.insert(.media(path: url.path), at: 0)
            } else {
                continue
            }
            rest.removeSubrange(range)
        }
        return (rest, images)
    }

    /// Components run from the innermost block outwards: a list item's own list follows it.
    private static func listItem(in intent: PresentationIntent) -> (marker: String, depth: Int)? {
        let components = intent.components
        guard let index = components.firstIndex(where: { if case .listItem = $0.kind { true } else { false } }),
            case .listItem(let ordinal) = components[index].kind
        else { return nil }
        let lists = components.filter { $0.kind == .orderedList || $0.kind == .unorderedList }
        let ordered =
            components[(index + 1)...].first { $0.kind == .orderedList || $0.kind == .unorderedList }?
            .kind == .orderedList
        return (ordered ? "\(ordinal)." : "•", max(lists.count - 1, 0))
    }

    /// Where a run of a table sits: its table, its row (`nil` for the header) and its column.
    private static func tableCell(_ intent: PresentationIntent) -> (
        table: Int, columns: [PresentationIntent.TableColumn], row: Int?, column: Int
    )? {
        var column: Int?
        var row: Int?
        for component in intent.components {
            switch component.kind {
            case .tableCell(let index): column = index
            case .tableRow: row = component.identity
            case .table(let columns):
                guard let column else { return nil }
                return (component.identity, columns, row, column)
            default: continue
            }
        }
        return nil
    }
}

#if DEBUG
    /// Tests: how many times `MarkdownBlock.blocks(of:)` parsed each of the texts a test watches, which other tests parsing at
    /// the same time don't move. Other texts aren't kept.
    final class ParseCounts: @unchecked Sendable {
        static let shared = ParseCounts()
        private let lock = NSLock()
        private var counts: [String: Int] = [:]

        func watch(_ text: String) { lock.withLock { counts[text] = 0 } }
        func add(_ text: String) { lock.withLock { if let count = counts[text] { counts[text] = count + 1 } } }
        func count(_ text: String) -> Int { lock.withLock { counts[text, default: 0] } }
    }
#endif

/// Renders a Markdown reply, block by block.
struct MarkdownView: View {
    let blocks: [MarkdownBlock]
    /// The Markdown the blocks came from, which a message's detected items are found in; `nil`
    /// for blocks made some other way.
    private let source: String?
    @Environment(\.messageTextSize) private var messageSize
    @Environment(\.detectedText) private var detectedText
    #if os(iOS)
        /// Find's words, marked as each block is styled. The Mac's text views mark their own.
        private var foundWords = FoundWords()
    #endif

    init(_ markdown: String) {
        blocks = MarkdownBlock.blocks(of: markdown)
        source = markdown
    }

    init(blocks: [MarkdownBlock]) {
        self.blocks = blocks
        source = nil
    }

    /// The dates, places, numbers and paths found in this message, when this is its text rather
    /// than other words shown inside it, such as a file it names.
    private var found: [DetectedItem] {
        guard let source, let detectedText, detectedText.text == source else { return [] }
        return detectedText.items
    }

    /// The blocks with those marked.
    private var shownBlocks: [MarkdownBlock] {
        let items = found
        guard let source, !items.isEmpty else { return blocks }
        return DetectedText.marked(blocks, source: source, items: items)
    }

    var body: some View {
        // As wide as its text, for a bubble around it.
        VStack(alignment: .leading, spacing: Theme.messageBlockSpacing) {
            ForEach(parts) { part in
                switch part.kind {
                case .text(let text, let headed):
                    replyText(text).padding(.top, headed ? 4 : 0)
                case .flow(let blocks, let headed):
                    #if os(macOS)
                        MessageText(content: .reply(blocks, size: messageSize)).padding(.top, headed ? 4 : 0)
                    #endif
                case .block(let block): view(for: block)
                case .pile(let blocks): PicturePile(blocks: blocks)
                }
            }
        }
        .messageFont()
        .foregroundStyle(Theme.ink)
        .messageTextSelection()
        .detectedTextActions(found)
    }

    /// What the reply draws. On the Mac, paragraphs, headings, list items and quotes in a row are
    /// one AppKit text view (`MessageText`), so a drag selects across them all. On iPhone, where
    /// Select Text shows the words in a sheet, paragraphs and headings in a row are one `Text`.
    /// Either way there's one selectable view where there was one per paragraph: the Mac checked
    /// each on every move of the pointer, which slowed long chats down.
    private struct Part: Identifiable {
        let id: String
        let kind: Kind
        enum Kind {
            /// `headed`: it starts with a heading, which gets a little more room above it.
            case text(AttributedString, headed: Bool)
            case flow([MarkdownBlock], headed: Bool)
            case block(MarkdownBlock)
            case pile([MarkdownBlock])
        }
    }

    private var parts: [Part] {
        #if os(macOS)
            var kinds: [Part.Kind] = []
            for piece in PictureRun.parts(shownBlocks) {
                switch piece {
                case .pile(let blocks):
                    kinds.append(.pile(blocks))
                case .block(let block):
                    switch block {
                    case .paragraph, .heading, .listItem, .quote:
                        if case .flow(let run, let headed) = kinds.last {
                            kinds[kinds.count - 1] = .flow(run + [block], headed: headed)
                        } else {
                            let headed = if case .heading = block { true } else { false }
                            kinds.append(.flow([block], headed: headed))
                        }
                    default:
                        kinds.append(.block(block))
                    }
                }
            }
            return identified(kinds)
        #else
            return textParts
        #endif
    }

    private var textParts: [Part] {
        var kinds: [Part.Kind] = []
        for piece in PictureRun.parts(shownBlocks) {
            switch piece {
            case .pile(let blocks):
                kinds.append(.pile(blocks))
            case .block(let block):
                let styledPiece: AttributedString
                let headed: Bool
                switch block {
                case .paragraph(let text):
                    styledPiece = styled(text)
                    headed = false
                case .heading(let level, let text):
                    let size = headingSize(level)
                    var heading = text
                    heading.font = .system(size: size, weight: .semibold)
                    styledPiece = styled(heading, size: size, weight: .semibold)
                    headed = true
                default:
                    kinds.append(.block(block))
                    continue
                }
                if case .text(let previous, let startsHeaded) = kinds.last {
                    var blank = AttributedString("\n\n")
                    blank.font = .system(size: Self.blankLineSize(gap: Theme.messageBlockSpacing + (headed ? 4 : 0)))
                    kinds[kinds.count - 1] = .text(previous + blank + styledPiece, headed: startsHeaded)
                } else {
                    kinds.append(.text(styledPiece, headed: headed))
                }
            }
        }
        return identified(kinds)
    }

    /// A pile keeps the first picture's identity as more pictures arrive; the rest keep their place.
    private func identified(_ kinds: [Part.Kind]) -> [Part] {
        kinds.enumerated().map { index, kind in
            if case .pile(let blocks) = kind {
                Part(id: PictureRun.identity(blocks, at: index), kind: kind)
            } else {
                Part(id: "part-\(index)", kind: kind)
            }
        }
    }

    /// Text ignores paragraph spacing, so blocks in one `Text` are parted by a blank line in a
    /// small font. With the line spacing under the line before it and under itself, a blank line
    /// this size leaves `gap` between them, as the stack leaves between the rest. Worked out, not
    /// fixed: a fixed size drifts from the stack's gap whenever the line spacing changes.
    static func blankLineSize(gap: CGFloat) -> CGFloat {
        let font = CTFontCreateUIFontForLanguage(.system, 100, nil)
        let lineHeight = font.map { (CTFontGetAscent($0) + CTFontGetDescent($0) + CTFontGetLeading($0)) / 100 } ?? 1.2
        return max(gap - 2 * Theme.messageLineSpacing, 1) / lineHeight
    }

    private func headingSize(_ level: Int) -> CGFloat {
        messageSize + (level == 1 ? 5 : level == 2 ? 2 : 0)
    }

    @ViewBuilder private func view(for block: MarkdownBlock) -> some View {
        switch block {
        case .paragraph(let text):
            replyText(styled(text))
        case .heading(let level, let text):
            let size = headingSize(level)
            replyText(styled(text, size: size, weight: .semibold), size: size)
                .font(.system(size: size, weight: .semibold))
                .padding(.top, 4)
        case .listItem(let marker, let depth, let text):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(marker).foregroundStyle(Theme.secondaryInk).frame(minWidth: 14, alignment: .trailing)
                replyText(styled(text))
            }
            .padding(.leading, CGFloat(depth) * 18)
        case .quote(let text):
            replyText(styled(text), ink: Theme.secondaryInk)
                .foregroundStyle(Theme.secondaryInk)
                .padding(.leading, 12)
                .overlay(alignment: .leading) { Capsule().fill(Theme.border).frame(width: 3) }
        case .code(let language, let code):
            if language?.lowercased() == "mermaid" {
                DiagramBlock(source: code)
            } else {
                CodeBlock(language: language, code: code)
            }
        case .rule:
            Divider().overlay(Theme.border)
        case .media(let path, let voice):
            MediaView(path: path, voice: voice)
        case .image(let url, let alt):
            ReplyImage(source: .web(url), name: alt.isEmpty ? url.lastPathComponent : alt)
        case .table(let table):
            // In a chat a reply's tables are cards of their own beside its bubbles (`SplitReply`);
            // here, in a document or a routine's output, the table keeps its buttons without one.
            TableCard(table: table, framed: false)
        case .widget(let directive):
            InlineWidget(directive: directive)
        case .math(let source):
            MathBlock(source: source)
        }
    }

    /// Gives bold, italic and inline-code runs their own fonts (`MarkdownStyle`), and on iPhone
    /// marks Find's phrase.
    private func styled(
        _ text: AttributedString, size: CGFloat? = nil, weight: Font.Weight = .regular
    ) -> AttributedString {
        let text = MarkdownStyle.styled(text, size: size ?? messageSize, weight: weight)
        return text
    }

    /// iPhone draws shortened links; the Mac's paragraphs are a text view (`MessageText`).
    @ViewBuilder private func replyText(
        _ text: AttributedString, ink: Color = Theme.ink, size: CGFloat? = nil
    ) -> some View {
        #if os(iOS)
            InlineLinkReplyText(text: text, ink: ink, size: size, highlight: foundWords.highlight)
                .fixedSize(horizontal: false, vertical: true)
        #else
            Text(text).fixedSize(horizontal: false, vertical: true).tint(Theme.link)
        #endif
    }
}

enum MarkdownStyle {
    /// Gives bold, italic and inline-code runs their own fonts, and underlines links (which take
    /// the tint's colour). Text draws Markdown's bold and italic only while no explicit font is
    /// set, and the chat always sets one.
    static func styled(_ text: AttributedString, size: CGFloat, weight: Font.Weight = .regular) -> AttributedString {
        var text = text.underliningLinks()
        for (inline, range) in text.runs[\.inlinePresentationIntent] {
            guard let inline, !inline.isEmpty else { continue }
            if inline.contains(.code) {
                // Monospaced letters run large beside the text's, so they're set a step smaller.
                text[range].font = .system(size: size * 0.9, design: .monospaced)
                text[range].foregroundColor = Theme.codeInk
                text[range].backgroundColor = Theme.codeChip
                continue
            }
            var font = Font.system(size: size, weight: inline.contains(.stronglyEmphasized) ? .semibold : weight)
            if inline.contains(.emphasized) { font = font.italic() }
            text[range].font = font
        }
        return text
    }
}

extension String {
    fileprivate var nonEmpty: String? { isEmpty ? nil : self }
}
