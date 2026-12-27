import HermesKit
import SwiftUI

/// A message you're replying to, or words you picked from one: shown above the message box, then
/// sent as `>` quote lines, each with your answer to it under it, before the rest of your text. In
/// a room the reply also @mentions the author, so only it answers.
struct QuotedMessage: Hashable {
    let author: String
    /// One line, for the chip above the message box.
    let excerpt: String
    /// The room member to address; `nil` in a chat with one agent.
    var mention: String?
    /// The lines sent as the quote: the excerpt, or the words you selected.
    private var quoted: [String]
    /// What you said to this quote alone; it goes under it.
    var note = ""

    /// Part of a message you selected, kept whole and line by line: you picked those words.
    init(author: String, selection: String, mention: String? = nil, note: String = "") {
        self.author = author
        self.mention = mention
        self.note = note.trimmingCharacters(in: .whitespacesAndNewlines)
        quoted = selection.split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        let flat = quoted.joined(separator: " ")
        excerpt = flat.count > 200 ? String(flat.prefix(200)) + "…" : flat
    }

    init(author: String, text: String, mention: String? = nil) {
        self.author = author
        self.mention = mention
        // Plain words: no attachment, `MEDIA:`, widget or table lines, no Markdown marks.
        let kept = AttachmentRef.split(text).text.split(whereSeparator: \.isNewline)
            .filter {
                !$0.trimmingCharacters(in: .whitespaces).hasPrefix("MEDIA:") && !MarkdownBlock.isDeliveryMarker($0)
                    && WidgetDirective.parse($0) == nil
            }
        let (lines, headers) = Self.withoutTables(kept)
        // A message that's only a table is quoted as its columns' names.
        let joined =
            lines.contains { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            ? lines.joined(separator: " ") : headers.joined(separator: ", ")
        let flat =
            (try? AttributedString(
                markdown: joined, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
            .map { String($0.characters) } ?? joined
        excerpt = flat.count > 200 ? String(flat.prefix(200)) + "…" : flat
        quoted = [excerpt]
    }

    /// `lines` without their tables' rows (a header, its `|---|` line and the rows under it), and
    /// the first table's header cells that have words. Pipes in a code block stay.
    static func withoutTables(_ lines: [Substring]) -> (lines: [Substring], headers: [String]) {
        var kept: [Substring] = []
        var headers: [String] = []
        var inFence = false
        var inTable = false
        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") { inFence.toggle() }
            if inTable, !inFence, trimmed.contains("|") { continue }
            inTable = false
            if !inFence, isTableSeparator(trimmed), let header = kept.last, header.contains("|") {
                kept.removeLast()
                if headers.isEmpty { headers = cells(of: header) }
                inTable = true
                continue
            }
            kept.append(line)
        }
        return (kept, headers)
    }

    /// A table's line under its header: cells of dashes, each maybe with a colon at either end.
    private static func isTableSeparator(_ line: String) -> Bool {
        guard line.contains("-") else { return false }
        var cells = line.split(separator: "|", omittingEmptySubsequences: false)
        if line.hasPrefix("|") { cells.removeFirst() }
        if line.hasSuffix("|"), !cells.isEmpty { cells.removeLast() }
        guard line.contains("|") || cells.count > 1 else { return false }
        return !cells.isEmpty
            && cells.allSatisfy { cell in
                let cell = cell.trimmingCharacters(in: .whitespaces)
                let dashes = cell.drop { $0 == ":" }.reversed().drop { $0 == ":" }
                return !dashes.isEmpty && dashes.allSatisfy { $0 == "-" }
                    && cell.count - dashes.count <= 2
            }
    }

    private static func cells(of row: Substring) -> [String] {
        row.trimmingCharacters(in: .whitespaces)
            .split(separator: "|", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    /// One kept in a draft, as `saved` wrote it.
    init(_ saved: DraftQuote) {
        author = saved.author
        excerpt = saved.excerpt
        mention = saved.mention
        quoted = saved.lines
        note = saved.note
    }

    /// As the conversation's draft keeps it, so it's still waiting when you come back.
    var saved: DraftQuote {
        DraftQuote(author: author, excerpt: excerpt, mention: mention, lines: quoted, note: note)
    }

    /// What you said, without the spaces around it: the chip's field edits `note` as you type.
    var reply: String { note.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The same words from the same author, whatever you said to them.
    func isSameQuote(as other: QuotedMessage) -> Bool {
        author == other.author && quoted == other.quoted && mention == other.mention
    }

    /// Its `>` lines, the author's name on the first, then your answer to it.
    fileprivate var block: String {
        let lines = quoted.enumerated().map { index, line in index == 0 ? "> \(author): \(line)" : "> \(line)" }
        return lines.joined(separator: "\n") + (reply.isEmpty ? "" : "\n\n" + reply)
    }

    /// A sent message in the order it reads: quotes, each run of `> ` lines on one line, and your
    /// words between and after them. Only a message that starts with a quote has any, and only
    /// `> Name: ` starts one, so a Markdown quote of your own in the middle stays your words.
    enum Part: Equatable {
        case quote(String)
        case text(String)

        var isQuote: Bool {
            if case .quote = self { true } else { false }
        }
    }

    static func parts(_ text: String) -> [Part] {
        let lines = text.components(separatedBy: "\n")
        guard let first = lines.first(where: { !$0.allSatisfy(\.isWhitespace) }), startsQuote(first) else {
            return text.isEmpty ? [] : [.text(text)]
        }
        var parts: [Part] = []
        var words: [String] = []
        func endWords() {
            let joined = words.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !joined.isEmpty { parts.append(.text(joined)) }
            words = []
        }
        var rest = lines[...]
        while let line = rest.first {
            // A quote follows a blank line, or starts the message.
            if startsQuote(line), words.last?.allSatisfy(\.isWhitespace) ?? true {
                endWords()
                let block = rest.prefix { $0.hasPrefix("> ") }
                parts.append(.quote(block.map { $0.dropFirst(2) }.joined(separator: " ")))
                rest = rest.dropFirst(block.count)
            } else {
                words.append(line)
                rest = rest.dropFirst()
            }
        }
        endWords()
        return parts
    }

    /// `> Name: words`, as `block` writes a quote's first line.
    private static func startsQuote(_ line: String) -> Bool {
        line.wholeMatch(of: /> [^:]{1,80}: .*/) != nil
    }

    /// The quotes in a sent message, and your words around them, in order, one after another.
    static func split(_ text: String) -> (quotes: [String], text: String) {
        let parts = parts(text)
        let quotes = parts.compactMap { if case .quote(let quote) = $0 { quote } else { nil } }
        guard !quotes.isEmpty else { return ([], text) }
        let words = parts.compactMap { if case .text(let words) = $0 { words } else { nil } }
        return (quotes, words.joined(separator: "\n\n"))
    }
}

extension [QuotedMessage] {
    /// Adds a quote after the ones waiting. The same words twice are one quote, and what you said
    /// to them the second time replaces what you said the first.
    /// Says where it is now.
    @discardableResult mutating func add(_ quote: QuotedMessage) -> Int {
        if let index = firstIndex(where: { $0.isSameQuote(as: quote) }) {
            if !quote.reply.isEmpty { self[index].note = quote.reply }
            return index
        }
        append(quote)
        return count - 1
    }

    /// You answered at least one quote, so there's a message even with the box empty.
    var hasReplies: Bool { contains { !$0.reply.isEmpty } }

    /// Your message with the quotes in front, a blank line between them so each stays its own. In
    /// a room it addresses each quoted member once.
    func message(_ text: String) -> String {
        guard !isEmpty else { return text }
        var mentions: [String] = []
        for mention in compactMap(\.mention) where !mentions.contains(mention) { mentions.append(mention) }
        let reply = (mentions.map { "@\($0)" } + (text.isEmpty ? [] : [text])).joined(separator: " ")
        return (map(\.block) + (reply.isEmpty ? [] : [reply])).joined(separator: "\n\n")
    }
}

/// What your message will be, above the message box: a message you're replying to, words you
/// quoted from one and what you said to them, or that you're editing. The button drops it.
struct ReplyChip: View {
    let text: String
    /// What you said to this quote, under it.
    var note = ""
    let cancelLabel: String
    /// Escape drops it too. One chip at a time answers Escape.
    var escapes = true
    /// Clicking the chip changes what you said; `nil` where there's nothing to change.
    var edit: (() -> Void)?
    let cancel: () -> Void
    /// iPhone: the reply just asked for went here. Quotes left waiting from before sit above it,
    /// so their first line read as what the swipe had quoted.
    var lit = false
    /// While the find bar is open, Escape closes it instead.
    @Environment(\.chatFinder) private var finder

    init(
        quote: QuotedMessage, escapes: Bool = true, lit: Bool = false, edit: @escaping () -> Void,
        cancel: @escaping () -> Void
    ) {
        text = "\(quote.author): \(quote.excerpt)"
        note = quote.reply
        cancelLabel = String(localized: "Don't reply to \(quote.author)")
        self.escapes = escapes
        self.lit = lit
        self.edit = edit
        self.cancel = cancel
    }

    init(text: String, cancelLabel: String, cancel: @escaping () -> Void) {
        self.text = text
        self.cancelLabel = cancelLabel
        self.cancel = cancel
    }

    var body: some View {
        HStack(spacing: 8) {
            label
            Button(action: cancel) {
                Image(systemName: "xmark")
                    .zoomedFont(size: 11, weight: .semibold)
                    .zoomedFrame(width: 24, height: 24)
                    .contentShape(Rectangle())
                    .touchTarget(width: 24, height: 24)
            }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.secondaryInk)
            .keyboardShortcut(escapes && finder?.isFinding != true ? .cancelAction : nil)
            .macTip("Cancel", shortcut: escapes && finder?.isFinding != true ? .escape : nil, hint: false)
            .accessibilityLabel(Text(cancelLabel))
        }
        .padding(.leading, 12)
        .padding(.trailing, 4)
        .padding(.vertical, note.isEmpty ? 0 : 6)
        .zoomedFrame(minHeight: 34)
        #if os(macOS)
            // The box is solid, so a quote is a card on it: `Theme.surface` with `Theme.border`.
            .composerOverBox()
        #else
            // A lighter step over whatever colour the box's glass has (`Theme.cardOnGlass`): the
            // system's fill all but vanished there in dark mode, and a solid grey was darker than the
            // box in a window you aren't at. The hairline gives the edge in light mode.
            .background(Theme.cardOnGlass, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(lit ? Theme.ink.opacity(0.7) : Theme.cardOnGlassEdge, lineWidth: lit ? 1.5 : 1)
                .allowsHitTesting(false)
            }
        #endif
    }

    @ViewBuilder private var label: some View {
        let words = VStack(alignment: .leading, spacing: 2) {
            Text(text)
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1, accessibility: 3)
            if !note.isEmpty {
                Text(note)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1, accessibility: 3)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if let edit {
            Button(action: edit) { words.contentShape(Rectangle()) }
                .buttonStyle(.clickable)
                .accessibilityHint(note.isEmpty ? Text("Reply to this quote") : Text("Change your reply"))
                .accessibilityLabel(Text(note.isEmpty ? text : "\(text). Your reply: \(note)"))
        } else {
            words
        }
    }
}

/// The quotes waiting above the message box, oldest first. Escape drops the newest. Past four
/// they scroll, so a long list doesn't push the conversation off an iPhone's screen. Clicking one
/// opens what you said to it, to change.
struct QuoteChips: View {
    @Binding var quotes: [QuotedMessage]
    /// The quote whose reply is open, by its place in the list.
    @State private var editing: Int?
    @Environment(\.quoteAsk) private var ask
    /// iPhone: the chip the latest reply went to, outlined for a moment (`ReplyChip.lit`).
    @State private var lit: Int?

    var body: some View {
        ScrollViewReader { proxy in
            chips
                #if os(iOS)
                    .onChange(of: ask.count) {
                        guard let index = ask.index else { return }
                        lit = index
                        withAnimation(.smooth(duration: 0.25)) { proxy.scrollTo(index) }
                    }
                    .task(id: lit) {
                        guard lit != nil, (try? await Task.sleep(for: .seconds(1.5))) != nil else { return }
                        withAnimation(.easeOut(duration: 0.3)) { lit = nil }
                    }
                #endif
        }
    }

    private var chips: some View {
        ScrollView {
            VStack(spacing: 4) {
                ForEach(Array(quotes.enumerated()), id: \.offset) { index, quote in
                    ReplyChip(quote: quote, escapes: index == quotes.count - 1, lit: lit == index) {
                        editing = index
                    } cancel: {
                        editing = nil
                        quotes.remove(at: index)
                    }
                    #if os(macOS)
                        .background(WindowEdgesReader(room: rooms.room(index)).accessibilityHidden(true))
                        .onGeometryChange(for: CGSize.self) {
                            $0.size
                        } action: {
                            chipSize = $0
                        }
                        .popover(
                            isPresented: isEditing(index),
                            attachmentAnchor: .rect(.rect(placement(index).anchor)), arrowEdge: .top
                        ) {
                            if quotes.indices.contains(index) {
                                ReplyField(
                                    excerpt: quote.excerpt, note: $quotes[index].note, width: placement(index).width
                                ) {
                                    editing = nil
                                }
                            }
                        }
                    #else
                        .popover(isPresented: isEditing(index), arrowEdge: .top) {
                            if quotes.indices.contains(index) {
                                ReplyField(excerpt: quote.excerpt, note: $quotes[index].note) { editing = nil }
                                .presentationCompactAdaptation(.popover)
                            }
                        }
                    #endif
                }
            }
        }
        .thinScroller()
        .scrollBounceBehavior(.basedOnSize)
        // The newest is the one just added.
        .defaultScrollAnchor(.bottom)
        .frame(maxHeight: 168)
        .fixedSize(horizontal: false, vertical: true)
        // Chips scrolled part of the way out end in the corners the others have.
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    #if os(macOS)
        /// Each chip's window edges, kept current while its Reply is open.
        @State private var rooms = ChipWindows()
        /// The chips are as wide as each other.
        @State private var chipSize = CGSize.zero
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        private func placement(_ index: Int) -> ReplyPopoverPlacement {
            ReplyPopoverPlacement(
                anchor: CGRect(origin: .zero, size: chipSize), room: editing == index ? rooms.room(index).room : nil,
                width: Theme.zoomed(ReplyPopoverPlacement.width, for: dynamicTypeSize))
        }
    #endif

    private func isEditing(_ index: Int) -> Binding<Bool> {
        Binding(get: { editing == index }, set: { if !$0, editing == index { editing = nil } })
    }
}

#if os(macOS)
    @MainActor private final class ChipWindows {
        private var rooms: [Int: WindowEdges] = [:]

        func room(_ index: Int) -> WindowEdges {
            if let room = rooms[index] { return room }
            let room = WindowEdges()
            rooms[index] = room
            return room
        }
    }
#endif
