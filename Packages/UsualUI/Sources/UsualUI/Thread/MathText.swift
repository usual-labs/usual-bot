import Foundation
import HermesKit

/// Maths in a reply, typeset by KaTeX in a web view (`RenderedBlock`). `display`: a formula on its
/// own lines (`$$…$$` or `\[…\]`), whose `text` is the TeX. Otherwise a paragraph with `$…$` or
/// `\(…\)` in it, whose `text` is the paragraph's Markdown: the whole paragraph is set in the page,
/// so the formulas sit in the line.
struct MathSource: Equatable {
    let text: String
    let display: Bool
}

enum MathText {
    /// A formula found in a paragraph: where it is, in characters, and its TeX.
    struct Span: Equatable {
        let range: Range<Int>
        let tex: String
        let display: Bool
    }

    // MARK: - Formulas on their own lines

    /// The display formula starting at `lines[index]`: its TeX and the index after its last line.
    /// `nil` unless the line is only an opener (`$$` or `\[`), or a whole formula ("$$x$$"), and
    /// a line ending in the closer follows. So "$$x$$ is the score." stays a paragraph, and an
    /// unclosed "$$" leaves every line after it to the parser, `MEDIA:` lines included.
    static func displayFormula(in lines: [Substring], at index: Int) -> (tex: String, end: Int)? {
        let trimmed = lines[index].trimmingCharacters(in: .whitespaces)
        for (opener, closer) in [("$$", "$$"), (#"\["#, #"\]"#)] where trimmed.hasPrefix(opener) {
            let rest = trimmed.dropFirst(opener.count)
            if rest.isEmpty {
                var tex: [String] = []
                for next in (index + 1)..<lines.count {
                    let line = lines[next].trimmingCharacters(in: .whitespaces)
                    if line.hasSuffix(closer) {
                        tex.append(String(line.dropLast(closer.count)))
                        return (tex.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines), next + 1)
                    }
                    tex.append(String(lines[next]))
                }
                return nil
            }
            guard rest.hasSuffix(closer), rest.count > closer.count else { return nil }
            let tex = rest.dropLast(closer.count).trimmingCharacters(in: .whitespaces)
            // "$$5 and $$6" in prose isn't a formula.
            guard !tex.isEmpty, !tex.contains(opener) else { return nil }
            return (tex, index + 1)
        }
        return nil
    }

    // MARK: - Formulas in a paragraph

    /// The formulas in `text`, in order. `$…$` follows Pandoc's rule so prices aren't maths: the
    /// opening `$` has a character right after it, the closing one a character right before it and
    /// no digit after it, so "$5 and $10" stays as written. Code spans and `\$` are skipped.
    static func spans(in text: String) -> [Span] {
        let chars = Array(text)
        var spans: [Span] = []
        var index = 0
        func find(_ needle: [Character], from start: Int) -> Int? {
            guard needle.count <= chars.count else { return nil }
            var at = start
            while at + needle.count <= chars.count {
                if Array(chars[at..<(at + needle.count)]) == needle, at == 0 || chars[at - 1] != "\\" { return at }
                at += 1
            }
            return nil
        }
        while index < chars.count {
            let char = chars[index]
            if char == "`" {
                var run = 0
                while index + run < chars.count, chars[index + run] == "`" { run += 1 }
                let fence = Array(repeating: Character("`"), count: run)
                index = find(fence, from: index + run).map { $0 + run } ?? index + run
                continue
            }
            if char == "\\", index + 1 < chars.count {
                if chars[index + 1] == "(", let end = find(["\\", ")"], from: index + 2) {
                    let tex = String(chars[(index + 2)..<end]).trimmingCharacters(in: .whitespaces)
                    if !tex.isEmpty { spans.append(Span(range: index..<(end + 2), tex: tex, display: false)) }
                    index = end + 2
                } else {
                    index += 2
                }
                continue
            }
            guard char == "$" else {
                index += 1
                continue
            }
            if index + 1 < chars.count, chars[index + 1] == "$" {
                if let end = find(["$", "$"], from: index + 2) {
                    let tex = String(chars[(index + 2)..<end]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !tex.isEmpty { spans.append(Span(range: index..<(end + 2), tex: tex, display: true)) }
                    index = end + 2
                } else {
                    index += 2
                }
                continue
            }
            guard index + 1 < chars.count, !chars[index + 1].isWhitespace else {
                index += 1
                continue
            }
            var end = index + 1
            var closing: Int?
            while end < chars.count, chars[end] != "\n" || end + 1 < chars.count && chars[end + 1] != "\n" {
                if chars[end] == "$", chars[end - 1] != "\\", !chars[end - 1].isWhitespace,
                    end + 1 >= chars.count || !chars[end + 1].isNumber
                {
                    closing = end
                    break
                }
                end += 1
            }
            if let closing {
                spans.append(
                    Span(range: index..<(closing + 1), tex: String(chars[(index + 1)..<closing]), display: false))
                index = closing + 1
            } else {
                index += 1
            }
        }
        return spans
    }

    /// A reply's Markdown between its file and widget lines, in turns: Markdown to parse, and
    /// paragraphs with a formula in them to set in the page.
    enum Chunk: Equatable {
        case markdown([Substring])
        case math(String)
    }

    /// Splits `lines` where a plain paragraph has a formula; the rest stays together, so lists and
    /// code keep parsing as one.
    static func chunks(_ lines: [Substring]) -> [Chunk] {
        guard lines.contains(where: { $0.contains("$") || $0.contains(#"\("#) }) else { return [.markdown(lines)] }
        var result: [Chunk] = []
        var plain: [Substring] = []
        var paragraph: [Substring] = []
        var inFence = false
        func endParagraph() {
            defer { paragraph = [] }
            guard !paragraph.isEmpty else { return }
            let text = paragraph.joined(separator: "\n")
            guard isPlainParagraph(paragraph), !spans(in: text).isEmpty else {
                plain += paragraph
                return
            }
            if !plain.isEmpty { result.append(.markdown(plain)) }
            plain = []
            result.append(.math(text))
        }
        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                endParagraph()
                inFence.toggle()
                plain.append(line)
            } else if inFence {
                plain.append(line)
            } else if trimmed.isEmpty {
                endParagraph()
                plain.append(line)
            } else {
                paragraph.append(line)
            }
        }
        endParagraph()
        if !plain.isEmpty { result.append(.markdown(plain)) }
        return result
    }

    /// Whether a run of lines is a plain paragraph: no heading, list, quote, table or code, which
    /// keep their own rendering (a formula in them shows as its TeX).
    static func isPlainParagraph(_ lines: [Substring]) -> Bool {
        lines.allSatisfy { line in
            // Indented, it may belong to a list item above it: taking it out would split the list.
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if line.first?.isWhitespace == true || trimmed.isEmpty { return false }
            if ["#", ">", "|", "```", "~~~", "- ", "* ", "+ ", "::"].contains(where: { trimmed.hasPrefix($0) }) {
                return false
            }
            let digits = trimmed.prefix { $0.isNumber }
            if !digits.isEmpty, let next = trimmed.dropFirst(digits.count).first, next == "." || next == ")" {
                return false
            }
            return true
        }
    }

    // MARK: - The page's HTML

    /// A paragraph as HTML for the page: bold, italic, code, struck-out and links from its
    /// Markdown, and each formula as an element KaTeX fills in. `find`: Find's phrase, marked in
    /// the words between the formulas (`words(paragraph:)`) with `style` on each `<mark>`.
    static func html(paragraph markdown: String, find: (query: String, style: String)? = nil) -> String {
        let (parsed, spans) = parsed(paragraph: markdown)
        let marks = find.map { marks(of: $0.query, in: parsed) } ?? []
        let open = find.map { "<mark style=\"\(escaped($0.style))\">" } ?? ""
        var html = ""
        var offset = 0
        for run in parsed.runs {
            let characters = Array(parsed[run.range].characters)
            // The run's words, the phrase's parts in it marked.
            var piece = ""
            var at = 0
            while at < characters.count {
                let place = offset + at
                if let mark = marks.first(where: { $0.contains(place) }) {
                    let end = min(mark.upperBound - offset, characters.count)
                    piece += open + text(characters[at..<end]) + "</mark>"
                    at = end
                } else {
                    let next = marks.first { $0.lowerBound > place }.map { $0.lowerBound - offset } ?? characters.count
                    let end = min(next, characters.count)
                    piece += text(characters[at..<end])
                    at = end
                }
            }
            offset += characters.count
            let inline = run.inlinePresentationIntent ?? []
            if inline.contains(.code) { piece = "<code>\(piece)</code>" }
            if inline.contains(.stronglyEmphasized) { piece = "<strong>\(piece)</strong>" }
            if inline.contains(.emphasized) { piece = "<em>\(piece)</em>" }
            if inline.contains(.strikethrough) { piece = "<del>\(piece)</del>" }
            if let link = run.link, ["http", "https", "mailto"].contains(link.scheme?.lowercased() ?? "") {
                piece = "<a href=\"\(escaped(link.absoluteString))\">\(piece)</a>"
            }
            html += piece
        }
        for (index, span) in spans.enumerated() {
            html = html.replacingOccurrences(
                of: "\u{E000}\(index)\u{E001}", with: element(span.tex, display: span.display))
        }
        return html
    }

    /// The words of a paragraph with maths in it as the page draws them, each run between two
    /// formulas on its own: what Find looks in. A formula is drawn by KaTeX, where nothing is
    /// marked, so a phrase that would run through one isn't found.
    static func words(paragraph markdown: String) -> [String] {
        let text = String(parsed(paragraph: markdown).0.characters)
        var words: [String] = []
        var start = text.startIndex
        for formula in formulas(in: text) + [text.endIndex..<text.endIndex] {
            words.append(String(text[start..<formula.lowerBound]))
            start = formula.upperBound
        }
        return words.filter { !$0.allSatisfy(\.isWhitespace) }
    }

    /// The paragraph's Markdown parsed, each formula swapped for a marker Markdown leaves alone,
    /// so `a_1*b*` stays TeX.
    private static func parsed(paragraph markdown: String) -> (AttributedString, [Span]) {
        let chars = Array(markdown)
        let spans = spans(in: markdown)
        var marked = ""
        var at = 0
        for (index, span) in spans.enumerated() {
            marked += String(chars[at..<span.range.lowerBound]) + "\u{E000}\(index)\u{E001}"
            at = span.range.upperBound
        }
        marked += String(chars[at...])
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        return ((try? AttributedString(markdown: marked, options: options)) ?? AttributedString(marked), spans)
    }

    /// Where the formulas' markers are in the parsed paragraph's text.
    private static func formulas(in text: String) -> [Range<String.Index>] {
        var found: [Range<String.Index>] = []
        var from = text.startIndex
        while let open = text[from...].firstIndex(of: "\u{E000}"),
            let close = text[open...].firstIndex(of: "\u{E001}")
        {
            found.append(open..<text.index(after: close))
            from = text.index(after: close)
        }
        return found
    }

    /// Where Find's phrase is in the parsed paragraph, in characters, within the words between
    /// formulas as `words(paragraph:)` gives them.
    private static func marks(of query: String, in parsed: AttributedString) -> [Range<Int>] {
        let text = String(parsed.characters)
        var marks: [Range<Int>] = []
        var start = text.startIndex
        for formula in formulas(in: text) + [text.endIndex..<text.endIndex] {
            let words = text[start..<formula.lowerBound]
            let base = text.distance(from: text.startIndex, to: start)
            for range in ChatFind.ranges(of: query, in: String(words)) {
                let piece = String(words)
                let lower = base + piece.distance(from: piece.startIndex, to: range.lowerBound)
                marks.append(lower..<(lower + piece.distance(from: range.lowerBound, to: range.upperBound)))
            }
            start = formula.upperBound
        }
        return marks
    }

    /// Words for the page: escaped, a line break kept.
    private static func text(_ characters: ArraySlice<Character>) -> String {
        escaped(String(characters)).replacingOccurrences(of: "\n", with: "<br>")
    }

    /// A formula for KaTeX to fill in: `RenderedPage`'s script renders every `.m`.
    static func element(_ tex: String, display: Bool) -> String {
        "<span class=\"m\" data-d=\"\(display ? 1 : 0)\">\(escaped(tex))</span>"
    }

    static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }
}
