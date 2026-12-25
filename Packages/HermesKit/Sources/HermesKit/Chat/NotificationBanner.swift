import Foundation

extension AgentAlert {
    /// A reply's first line, as a notification shows it. `plain.py`'s `banner` does the same for a push.
    ///
    /// The first non-empty line that isn't a fence, a table row or rule, or an image or attachment
    /// marker. Markdown marks come off that line. Longer than 140 characters, the first sentence is
    /// kept when one ends in time; longer still, the line is cut at a word and ends in `…`. A reply
    /// with no such line falls back to `plain`, then the same length rules. Not for a question or
    /// an approval: those keep `plain` and the 240-character limit.
    public static func banner(_ markdown: String) -> String {
        var inFence = false
        var chosen: String?
        for raw in markdown.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") || line.hasPrefix("~~~") {
                inFence.toggle()
                continue
            }
            if inFence || line.isEmpty || skipped(line) { continue }
            let words = stripped(line)
            if !words.isEmpty {
                chosen = words
                break
            }
        }
        return shortened(chosen ?? plain(markdown))
    }

    /// The words a notification posts for `kind`. A question or approval keeps today's text and limit.
    public static func notificationText(_ markdown: String, kind: Kind) -> String {
        if kind == .needsYou {
            let flat = plain(markdown)
            return flat.count > 240 ? String(flat.prefix(239)) + "…" : flat
        }
        return banner(markdown)
    }

    private static func skipped(_ line: String) -> Bool {
        if WidgetDirective.parse(line) != nil { return true }
        if line.hasPrefix("MEDIA:") || line.hasPrefix("@image:") || line.hasPrefix("@file:") { return true }
        if line.hasPrefix("![") && line.contains("](") { return true }
        if line.hasPrefix("|") || (line.hasSuffix("|") && line.contains("|")) { return true }
        return line.allSatisfy { "-*_=|: ".contains($0) }
    }

    private static func stripped(_ line: String) -> String {
        var text = line
        while text.hasPrefix(">") {
            text = String(text.dropFirst()).trimmingCharacters(in: .whitespaces)
        }
        if let heading = text.range(of: #"^#{1,6}\s+"#, options: .regularExpression) {
            text = String(text[heading.upperBound...])
        } else if let item = text.range(of: #"^([-*+]|\d+\.)\s+"#, options: .regularExpression) {
            text = String(text[item.upperBound...])
        }
        if let box = text.range(of: #"^\[[ xX]\]\s+"#, options: .regularExpression) {
            text = String(text[box.upperBound...])
        }
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        let words = (try? AttributedString(markdown: text, options: options)).map { String($0.characters) } ?? text
        return words.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    private static let limit = 140

    private static func shortened(_ line: String) -> String {
        let characters = Array(line)
        guard characters.count > limit else { return line }
        if let sentence = firstSentence(characters), sentence.count <= limit {
            return String(sentence)
        }
        let source = firstSentence(characters) ?? characters
        return cut(source)
    }

    /// The first sentence, when a terminator is far enough in and isn't an abbreviation or a version.
    private static func firstSentence(_ characters: [Character]) -> [Character]? {
        let abbreviations: Set<String> = ["e.g", "i.e", "vs", "etc"]
        for index in characters.indices {
            let mark = characters[index]
            if "。！？".contains(mark) {
                if index + 1 >= 20 { return Array(characters[...index]) }
                continue
            }
            guard ".!?".contains(mark) else { continue }
            let next = index + 1
            guard next < characters.count, characters[next] == " ", next >= 20 else { continue }
            if index > 0, characters[index - 1].isNumber { continue }
            if index > 0, characters[index - 1].isUppercase,
                index == 1 || characters[index - 2].isWhitespace
            {
                continue
            }
            let before = String(characters[..<index]).trimmingCharacters(in: .whitespaces)
            let token = before.split(separator: " ").last.map(String.init)?.lowercased() ?? ""
            if abbreviations.contains(token) { continue }
            return Array(characters[...index])
        }
        return nil
    }

    private static func cut(_ characters: [Character]) -> String {
        let head = Array(characters.prefix(limit))
        if let space = head.lastIndex(where: \.isWhitespace), space > 0 {
            return String(head[..<space]).trimmingCharacters(in: .whitespaces) + "…"
        }
        return String(head) + "…"
    }
}
