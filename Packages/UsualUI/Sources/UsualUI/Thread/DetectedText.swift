import Foundation
import HermesKit
import SwiftUI

/// A date, a street address, a phone number or a file path written in a message, which a tap or
/// click acts on, as in Messages: add it to Calendar, open it in Maps, call it, show it in Finder.
struct DetectedItem: Hashable, Sendable, Identifiable {
    enum Kind: Hashable, Sendable {
        /// `allDay`: it names a day without a time.
        case date(Date, duration: TimeInterval, timeZone: TimeZone?, allDay: Bool)
        case address
        case phone(String)
        /// `onThisMac`: the path is a file this Mac has and can read, which Finder can show.
        case path(String, onThisMac: Bool)
    }

    /// The words as they're written, which mark it in the message.
    let text: String
    let kind: Kind
    /// The line it's on, a calendar event's title.
    var line = ""

    var id: String { text }
}

/// Marks a detected item's words in a message's text.
enum DetectedTextAttribute: AttributedStringKey {
    typealias Value = DetectedItem
    static let name = "UsualDetectedText"
}

/// What a message's words were found to hold, handed down to the views that draw them.
struct DetectedTextFound: Equatable {
    /// The message's text, so a view that draws other words (a file opened from it) leaves them be.
    let text: String
    let items: [DetectedItem]
}

extension EnvironmentValues {
    @Entry var detectedText: DetectedTextFound? = nil
}

/// Finds a message's items once, off the main thread, and remembers them by the message and its
/// words: a chat's rows are drawn again on each word of a reply, and the detector is slow next to
/// drawing. A reply still coming in isn't looked at until it's done (`ItemView.isWriting`).
@MainActor enum DetectedText {
    struct Key: Hashable, Sendable {
        let id: Int
        let text: String
    }

    private static var found = RecentCache<Key, [DetectedItem]>(limit: 500)
    private static var markedBlocks = RecentCache<MarkKey, [MarkdownBlock]>(limit: 300)
    /// What both caches hold, for diagnostics.
    static var cacheSizes: (found: Int, marked: Int) {
        (found.sizes.newer + found.sizes.older, markedBlocks.sizes.newer + markedBlocks.sizes.older)
    }

    private struct MarkKey: Hashable {
        let source: String
        let items: [DetectedItem]
    }

    static func cached(_ key: Key) -> [DetectedItem]? { found.value(key) }

    static func detect(_ key: Key) async -> [DetectedItem] {
        if let items = found.value(key) { return items }
        let text = key.text
        let items = await Task.detached(priority: .userInitiated) { DetectedItem.find(in: text) }.value
        found.keep(items, for: key)
        return items
    }

    /// A reply's blocks with its items marked, remembered as its blocks are (`MarkdownBlock.blocks`).
    static func marked(_ blocks: [MarkdownBlock], source: String, items: [DetectedItem]) -> [MarkdownBlock] {
        let key = MarkKey(source: source, items: items)
        if let blocks = markedBlocks.value(key) { return blocks }
        let result = blocks.map { mark($0, with: items) }
        markedBlocks.keep(result, for: key)
        return result
    }

    private static func mark(_ block: MarkdownBlock, with items: [DetectedItem]) -> MarkdownBlock {
        switch block {
        case .paragraph(let text):
            return .paragraph(mark(text, with: items))
        case .heading(let level, let text):
            return .heading(level: level, mark(text, with: items))
        case .listItem(let marker, let depth, let text):
            return .listItem(marker: marker, depth: depth, mark(text, with: items))
        case .quote(let text):
            return .quote(mark(text, with: items))
        case .table(var table):
            table.header = table.header.map { mark($0, with: items) }
            table.rows = table.rows.map { $0.map { mark($0, with: items) } }
            return .table(table)
        default:
            return block
        }
    }

    /// `text` with every place it says one of `items` marked: a quiet underline in `ink`, not a
    /// link's colour, so a reply full of dates doesn't read as a page of links. Code and links are
    /// left alone. On iPhone the words are also a link (`url(for:)`) for a tap to find, drawn in
    /// `ink` rather than the tint.
    nonisolated static func mark(
        _ text: AttributedString, with items: [DetectedItem], ink: Color = Theme.ink
    ) -> AttributedString {
        var text = text
        // An address over two lines may be one line in a paragraph. Longest first, so a folder
        // or a day doesn't take the start of a path or a date with a time that names it.
        let spellings = items.enumerated().flatMap { index, item in
            Set([item.text, item.text.replacingOccurrences(of: "\n", with: " ")]).map { (index, item, $0) }
        }
        for (index, item, spelling) in spellings.sorted(by: { $0.2.count > $1.2.count }) {
            var start = text.startIndex
            while start < text.endIndex, let range = text[start...].range(of: spelling) {
                start = range.upperBound
                let taken = text[range].runs.contains {
                    $0.link != nil || $0.inlinePresentationIntent?.contains(.code) == true
                        || $0[DetectedTextAttribute.self] != nil
                }
                guard !taken, isWhole(range, in: text) else { continue }
                text[range][DetectedTextAttribute.self] = item
                text[range].underlineStyle = Text.LineStyle(pattern: .solid, color: ink.opacity(0.45))
                #if os(iOS)
                    text[range].link = url(for: index)
                    text[range].foregroundColor = ink
                #endif
            }
        }
        return text
    }

    /// Not part of a longer word or path: `/var/log/hermes` inside `/var/log/hermes/gateway.log`,
    /// or `555` inside `5550`. A full stop or dash after it counts only when more follows.
    private nonisolated static func isWhole(_ range: Range<AttributedString.Index>, in text: AttributedString) -> Bool {
        let characters = text.characters
        func joins(_ character: Character) -> Bool {
            character.isLetter || character.isNumber || "_/~\\".contains(character)
        }
        if range.lowerBound > characters.startIndex, joins(characters[characters.index(before: range.lowerBound)]) {
            return false
        }
        guard range.upperBound < characters.endIndex else { return true }
        let next = characters[range.upperBound]
        if joins(next) { return false }
        if ".-".contains(next) {
            let after = characters.index(after: range.upperBound)
            return after == characters.endIndex || !joins(characters[after])
        }
        return true
    }

    /// A tap on an item's words on iPhone opens this, which the message catches (`detectedTextActions`).
    nonisolated static func url(for index: Int) -> URL? { URL(string: "\(scheme):\(index)") }

    nonisolated static func item(for url: URL, in items: [DetectedItem]) -> DetectedItem? {
        guard url.scheme == scheme, let index = Int(url.absoluteString.dropFirst(scheme.count + 1)),
            items.indices.contains(index)
        else { return nil }
        return items[index]
    }

    private nonisolated static let scheme = "usualbot-detected"
}

extension DetectedItem {
    /// What `text` holds, in the order it's written; each spelling once. Code, links, file lines
    /// (`MEDIA:`) and widgets aren't looked in.
    static func find(in text: String) -> [DetectedItem] {
        let masked = masking(text)
        let original = text as NSString
        let all = NSRange(location: 0, length: original.length)
        var found: [(location: Int, item: DetectedItem)] = []
        var seen = Set<String>()
        func add(_ range: NSRange, _ kind: Kind) {
            let written = original.substring(with: range).trimmingCharacters(in: .whitespacesAndNewlines)
            guard written.count >= 3, seen.insert(written).inserted else { return }
            found.append((range.location, DetectedItem(text: written, kind: kind, line: line(around: range, in: text))))
        }
        for match in TextDetectors.actionable?.matches(in: masked, range: all) ?? [] {
            let written = original.substring(with: match.range)
            switch match.resultType {
            case .date:
                guard let date = match.date, isDate(written) else { continue }
                let allDay = !hasTime(written)
                add(match.range, .date(date, duration: match.duration, timeZone: match.timeZone, allDay: allDay))
            case .address:
                add(match.range, .address)
            case .phoneNumber:
                guard let number = match.phoneNumber, number.filter(\.isNumber).count >= 7 else { continue }
                add(match.range, .phone(number))
            default:
                continue
            }
        }
        for range in pathRanges(in: masked) {
            let written = original.substring(with: range)
            add(range, .path(written, onThisMac: isOnThisMac(written)))
        }
        return found.sorted { $0.location < $1.location }.map(\.item)
    }

    /// `text` with what isn't prose blanked out, every character to a space, so what's found in
    /// it sits where it does in `text`.
    static func masking(_ text: String) -> String {
        let masked = NSMutableString(string: text)
        // Every UTF-16 unit to a space, so the length stays; line breaks stay.
        func blank(_ range: NSRange) {
            let piece = masked.substring(with: range)
            masked.replaceCharacters(
                in: range, with: String(piece.utf16.map { $0 == 10 ? Character("\n") : Character(" ") }))
        }
        // Code blocks, a line at a time, and file and widget lines. By `lineRange`, which takes
        // "\r\n" for one line break as Markdown does.
        let string = text as NSString
        var location = 0
        var inFence = false
        while location < string.length {
            let lineRange = string.lineRange(for: NSRange(location: location, length: 0))
            let trimmed = string.substring(with: lineRange).trimmingCharacters(in: .whitespacesAndNewlines)
            let fence = trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~")
            if fence || inFence || trimmed.hasPrefix("MEDIA:") || trimmed.hasPrefix("::") { blank(lineRange) }
            if fence { inFence.toggle() }
            location = NSMaxRange(lineRange)
        }
        for pattern in maskedPatterns {
            let current = masked as String
            for match in pattern.matches(in: current, range: NSRange(location: 0, length: masked.length)) {
                blank(match.range)
            }
        }
        return masked as String
    }

    /// Inline code, Markdown links and images, and web and mail addresses.
    private static let maskedPatterns: [NSRegularExpression] = [
        #"`[^`\n]*`"#, #"!?\[[^\]\n]*\]\([^)\n]*\)"#, #"\b(?:https?|mailto|ftp):\S+"#, #"\bwww\.\S+"#,
    ].compactMap { try? NSRegularExpression(pattern: $0, options: .caseInsensitive) }

    /// The detector takes "now" and a year on its own for dates, which nobody means to schedule.
    private static func isDate(_ written: String) -> Bool {
        let words = written.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return !["now", "right now", "currently", "today", "tonight", "later"].contains(words)
            && !words.allSatisfy(\.isNumber)
    }

    private static func hasTime(_ written: String) -> Bool {
        written.range(
            of: #"\d:\d\d|\d\s?(?:am|pm|a\.m\.|p\.m\.)\b|\bnoon\b|\bmidnight\b|\d\s?h\b|\bo'clock\b"#,
            options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Absolute paths under a folder that holds files (`/Users/…`, `/home/…`, `/tmp/…`), `~/…`
    /// and `file://` addresses. Not any word with a slash: an API route or a command isn't a file.
    private static func pathRanges(in text: String) -> [NSRange] {
        guard let pathPattern else { return [] }
        let string = text as NSString
        return pathPattern.matches(in: text, range: NSRange(location: 0, length: string.length)).compactMap { match in
            var range = match.range
            // A sentence's full stop or a closing bracket after a path isn't part of it.
            while range.length > 0,
                ".,:;!?)]}'\"".contains(string.substring(with: NSRange(location: NSMaxRange(range) - 1, length: 1)))
            {
                range.length -= 1
            }
            return range.length > 2 ? range : nil
        }
    }

    private static let pathPattern = try? NSRegularExpression(
        pattern: #"(?<![\w.~/:\\-])(?:file://)?(?:~|/(?:\#(roots)))(?:/[^\s`'"<>()\[\]{}|*,;]+)+"#)

    private static let roots =
        "Users|home|tmp|var|etc|opt|private|Volumes|Applications|Library|System|usr|srv|mnt|root|workspace"

    /// The path itself: a `file://` address read, `~` as your own home folder. In the sandbox
    /// `NSHomeDirectory()` is the app's container, so the home folder comes from the user record.
    static func expandedPath(_ written: String) -> String {
        var path = written
        if path.lowercased().hasPrefix("file://") { path = URL(string: path)?.path ?? String(path.dropFirst(7)) }
        if path == "~" || path.hasPrefix("~/"), let home = getpwuid(getuid())?.pointee.pw_dir {
            path = String(cString: home) + path.dropFirst()
        }
        return path
    }

    /// What Copy Path copies: the path as written, a `file://` address read. Not `~` expanded: the
    /// path names a file on the gateway's machine, whose home folder isn't this device's.
    static func copiedPath(_ written: String) -> String {
        guard written.lowercased().hasPrefix("file://") else { return written }
        return URL(string: written)?.path ?? String(written.dropFirst(7))
    }

    /// Only on the Mac, where Finder can show it. A path in a reply is usually on the gateway's
    /// machine; it's here only when that's this Mac, and the sandbox can read it.
    static func isOnThisMac(_ written: String) -> Bool {
        #if os(macOS)
            FileManager.default.isReadableFile(atPath: expandedPath(written))
        #else
            false
        #endif
    }

    /// The line `range` is on, without Markdown's marks, short enough for an event's title.
    private static func line(around range: NSRange, in text: String) -> String {
        let string = text as NSString
        let lineRange = string.lineRange(for: NSRange(location: range.location, length: 0))
        var line = string.substring(with: lineRange).trimmingCharacters(in: .whitespacesAndNewlines)
        line = line.replacingOccurrences(of: #"^(?:#+|[-*+>]|\d+\.)\s+"#, with: "", options: .regularExpression)
        line = line.replacingOccurrences(of: #"[*_`]"#, with: "", options: .regularExpression)
        return line.count > 80 ? String(line.prefix(79)) + "…" : line
    }
}
