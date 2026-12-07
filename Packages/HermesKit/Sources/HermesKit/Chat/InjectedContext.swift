import Foundation

/// What Hermes adds to the end of a turn's message for the model alone: our plugin's
/// `<usual-bot-…>` lines and its own recalled memory. A text-only turn keeps it out of the
/// message, in the row's `api_content`; a turn with an image keeps it as a text part, which the
/// stored row flattens into the message's text after its `[Image attached at: …]` line (Hermes
/// #71998). So history can hand it back as if you'd written it.
///
/// A message naming a file (`@file:`) also gets what Hermes read from it, after an
/// `--- Attached Context ---` line, and warnings after `--- Context Warnings ---`
/// (`agent/context_references.py`). Its row keeps them, so they go too.
enum InjectedContext {
    private static let tags = ["usual-bot-voice", "usual-bot-turn", "usual-bot-context", "memory-context"]

    /// The message without the blocks Hermes added after it; unchanged when it has none.
    static func strip(_ message: String) -> String {
        var text = Substring(message)
        var stripped = false
        while true {
            let trimmed = text.trimmingSuffix(while: \.isWhitespace)
            guard let tag = tags.first(where: { trimmed.hasSuffix("</\($0)>") }),
                let open = trimmed.range(of: "<\(tag)", options: .backwards),
                open.lowerBound == trimmed.startIndex || trimmed[trimmed.index(before: open.lowerBound)].isNewline
            else { break }
            text = trimmed[..<open.lowerBound]
            stripped = true
        }
        let kept = stripped ? String(text.trimmingSuffix(while: \.isWhitespace)) : message
        return withoutReferences(kept)
    }

    private static let attachedMarker = "--- Attached Context ---"
    private static let warningsMarker = "--- Context Warnings ---"

    /// The message before Hermes's attached context and warnings. A file it names only there, as
    /// older Hermes took the `@file:` out of the words, goes back on a line of its own.
    private static func withoutReferences(_ message: String) -> String {
        guard let attached = markerLine(attachedMarker, in: message) ?? markerLine(warningsMarker, in: message)
        else { return message }
        var text = String(message[..<attached.lowerBound])
        if let warnings = markerLine(warningsMarker, in: text) { text = String(text[..<warnings.lowerBound]) }
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        var missing: [String] = []
        for line in message[attached.upperBound...].split(whereSeparator: \.isNewline) {
            if let ref = fileReference(line), !text.contains(ref), !missing.contains(ref) { missing.append(ref) }
        }
        return [text, missing.joined(separator: "\n")].filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Where `marker` stands on a line of its own; Hermes puts it after a blank line.
    private static func markerLine(_ marker: String, in text: String) -> Range<String.Index>? {
        var from = text.startIndex
        while let found = text.range(of: marker, range: from..<text.endIndex) {
            let starts = found.lowerBound == text.startIndex || text[text.index(before: found.lowerBound)].isNewline
            let ends = found.upperBound == text.endIndex || text[found.upperBound].isNewline
            if starts && ends { return found }
            from = found.upperBound
        }
        return nil
    }

    /// The `@file:` a block of attached context starts with (`📄 @file:notes.md (120 tokens)`).
    private static func fileReference(_ line: Substring) -> String? {
        let words = line.split(separator: " ", maxSplits: 1)
        guard words.count == 2, words[0].count == 1, !words[0].first!.isASCII, words[1].hasPrefix("@file:") else {
            return nil
        }
        let value = words[1].dropFirst("@file:".count)
        let token: Substring
        if let quote = value.first, "`\"'".contains(quote), let close = value.dropFirst().firstIndex(of: quote) {
            token = words[1][..<value.index(after: close)]
        } else {
            token = words[1].prefix { !$0.isWhitespace }
        }
        return AttachmentRef(line: String(token)) == nil ? nil : String(token)
    }
}

extension Substring {
    fileprivate func trimmingSuffix(while drop: (Character) -> Bool) -> Substring {
        var end = endIndex
        while end > startIndex, drop(self[index(before: end)]) { end = index(before: end) }
        return self[..<end]
    }
}
