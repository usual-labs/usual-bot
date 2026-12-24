#if os(macOS)
    import AppKit
    import SwiftUI

    /// What a message's text view shows.
    enum MessageTextContent: Equatable {
        /// A run of a reply's paragraphs, headings, list items and quotes.
        case reply([MarkdownBlock], size: CGFloat)
        /// Your words as you typed them, in your bubble, with the dates, places, numbers and paths
        /// found in them (`DetectedText`).
        case mine(String, size: CGFloat, found: [DetectedItem] = [])
        /// A table cell. A text view like the rest of the reply, so its words select by dragging
        /// and show the I-beam, and a link in it the pointing hand.
        case cell(AttributedString, size: CGFloat, isHeader: Bool, alignment: MarkdownTable.Alignment)
        /// A code block's code, in lines that don't wrap.
        case code(String, size: CGFloat)
    }

    /// A message's words as one attributed string, so a single text view shows them and a drag
    /// selects across paragraphs, headings, list items and quotes. Laid out as `MarkdownView`
    /// lays out the rest: blocks `Theme.messageBlockSpacing` apart and a list's items closer, a
    /// little more room above a heading, list markers in a column of their own.
    @MainActor enum RichText {
        /// Marks a quote's text, which gets a bar down its leading edge.
        nonisolated static let quoteBar = NSAttributedString.Key("UsualQuoteBar")
        /// Marks a detected date, place, number or path (a `DetectedTextBox`), which a click acts on.
        nonisolated static let detected = NSAttributedString.Key("UsualDetectedText")
        /// Marks a reply's block by its place: Find marks within each, as it counts (`FindText`).
        nonisolated static let findable = NSAttributedString.Key("UsualFindable")

        static func string(for content: MessageTextContent) -> NSAttributedString {
            switch content {
            case .reply(let blocks, let size): reply(blocks, size: size)
            case .mine(let text, let size, let found): mine(text, size: size, found: found)
            case .cell(let text, let size, let isHeader, let alignment):
                cell(text, size: size, isHeader: isHeader, alignment: alignment)
            case .code(let text, let size):
                NSAttributedString(
                    string: text,
                    attributes: [
                        .font: NSFont.monospacedSystemFont(ofSize: size, weight: .regular), .foregroundColor: ink,
                    ])
            }
        }

        static func reply(_ blocks: [MarkdownBlock], size: CGFloat) -> NSAttributedString {
            let result = NSMutableAttributedString()
            let markers = blocks.compactMap { block -> String? in
                if case .listItem(let marker, _, _) = block { marker } else { nil }
            }
            // As wide as the widest marker, so "10." lines up with "9.".
            let column = max(
                14, markers.map { ceil(($0 as NSString).size(withAttributes: [.font: font(size)]).width) }.max() ?? 0)
            for (index, block) in blocks.enumerated() {
                let paragraph = NSMutableParagraphStyle()
                paragraph.lineSpacing = Theme.messageLineSpacing
                // TextKit leaves the line spacing under a paragraph's last line too.
                paragraph.paragraphSpacing =
                    index == blocks.count - 1
                    ? 0 : spacing(after: block, before: blocks[index + 1]) - Theme.messageLineSpacing
                let piece: NSMutableAttributedString
                switch block {
                case .paragraph(let text):
                    piece = runs(text, size: size, color: ink)
                case .heading(let level, let text):
                    piece = runs(
                        text, size: size + (level == 1 ? 5 : level == 2 ? 2 : 0), weight: .semibold, color: ink)
                    if index > 0 { paragraph.paragraphSpacingBefore = 4 }
                case .listItem(let marker, let depth, let text):
                    // "⇥•⇥words": the marker right-aligned in its column, wrapped lines under the words.
                    let indent = CGFloat(depth) * 18
                    paragraph.firstLineHeadIndent = indent
                    paragraph.headIndent = indent + column + 8
                    paragraph.tabStops = [
                        NSTextTab(textAlignment: .right, location: indent + column),
                        NSTextTab(textAlignment: .left, location: indent + column + 8),
                    ]
                    piece = NSMutableAttributedString(
                        string: "\t\(marker)\t", attributes: [.font: font(size), .foregroundColor: secondaryInk])
                    piece.append(runs(text, size: size, color: ink))
                case .quote(let text):
                    paragraph.firstLineHeadIndent = 12
                    paragraph.headIndent = 12
                    piece = runs(text, size: size, color: secondaryInk)
                    piece.addAttribute(quoteBar, value: true, range: NSRange(location: 0, length: piece.length))
                default:
                    continue
                }
                // The words, not a list item's marker before them.
                let start =
                    if case .listItem(let marker, _, _) = block { ("\t\(marker)\t" as NSString).length } else { 0 }
                piece.addAttribute(
                    findable, value: index, range: NSRange(location: start, length: piece.length - start))
                if index < blocks.count - 1 {
                    piece.append(NSAttributedString(string: "\n", attributes: [.font: font(size)]))
                }
                piece.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: piece.length))
                result.append(piece)
            }
            return result
        }

        /// A list's items sit closer than paragraphs, so the list reads as one thing.
        private static func spacing(after block: MarkdownBlock, before next: MarkdownBlock) -> CGFloat {
            if case .listItem = block, case .listItem = next {
                Theme.messageItemSpacing
            } else {
                Theme.messageBlockSpacing
            }
        }

        /// Your message: shown as typed, with its addresses as links and its dates, places, numbers
        /// and paths marked.
        static func mine(_ text: String, size: CGFloat, found: [DetectedItem] = []) -> NSAttributedString {
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = Theme.messageLineSpacing
            let words = Links.detect(in: text)
            let result = runs(
                found.isEmpty ? words : DetectedText.mark(words, with: found), size: size, color: userInk, mine: true
            )
            result.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: result.length))
            return result
        }

        /// A table cell, set as `MarkdownTableView` sets the others: a bold header, the cell's own
        /// alignment.
        static func cell(
            _ text: AttributedString, size: CGFloat, isHeader: Bool, alignment: MarkdownTable.Alignment
        ) -> NSAttributedString {
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = Theme.messageLineSpacing
            paragraph.alignment =
                switch alignment {
                case .leading: .left
                case .center: .center
                case .trailing: .right
                }
            let result = runs(text, size: size, weight: isHeader ? .semibold : .regular, color: ink, inCell: true)
            // A cell that starts with a link's icon: its wrapped lines start under the label.
            if alignment == .leading, result.length > 0,
                let icon = (result.attribute(.attachment, at: 0, effectiveRange: nil) as? NSTextAttachment)?
                    .attachmentCell as? InlineLinkIcon
            {
                paragraph.headIndent = icon.cellSize().width
            }
            result.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: result.length))
            return result
        }

        /// The words as they'd be pasted: list markers followed by a space rather than tabs.
        static func plain(_ string: String) -> String {
            string.replacingOccurrences(of: "\u{2028}", with: "\n")
                .split(separator: "\n", omittingEmptySubsequences: false)
                .map { line in
                    let line = line.hasPrefix("\t") ? line.dropFirst() : line
                    return line.replacingOccurrences(of: "\t", with: " ")
                }
                .joined(separator: "\n")
        }

        /// Gives bold, italic, inline code and struck-out runs their fonts, and links an icon and
        /// a short label in the words' own colour (`link(_:url:ink:size:)`). In `mine`, your
        /// bubble, a link's icon takes the bubble's ink too.
        private static func runs(
            _ text: AttributedString, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor,
            mine: Bool = false, inCell: Bool = false
        ) -> NSMutableAttributedString {
            let result = NSMutableAttributedString()
            // A link's runs, kept until the link ends.
            var linked: (url: URL, runs: [NSAttributedString])?
            func endLink() {
                guard let done = linked else { return }
                result.append(link(done.runs, url: done.url, ink: mine ? color : nil, size: size, inCell: inCell))
                linked = nil
            }
            for run in text.runs {
                // A line break inside a block, which mustn't start a paragraph with its spacing.
                let words = String(text[run.range].characters).replacingOccurrences(of: "\n", with: "\u{2028}")
                let inline = run.inlinePresentationIntent ?? []
                var font: NSFont
                var color = color
                var chip: NSColor?
                if inline.contains(.code) {
                    // As `MarkdownView.styled`: a step smaller, quieter, on a faint chip.
                    font = .monospacedSystemFont(ofSize: size * 0.9, weight: .regular)
                    color = codeInk
                    chip = codeChip
                } else {
                    font = .systemFont(ofSize: size, weight: inline.contains(.stronglyEmphasized) ? .semibold : weight)
                    if inline.contains(.emphasized) {
                        font = NSFont(descriptor: font.fontDescriptor.withSymbolicTraits(.italic), size: size) ?? font
                    }
                }
                var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
                // Code keeps its columns.
                if chip == nil { attributes[.kern] = Theme.messageTracking }
                if let chip { attributes[.backgroundColor] = chip }
                if inline.contains(.strikethrough) {
                    attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
                }
                if let link = run.link { attributes[.link] = link }
                // A dotted underline, drawn by the text view (`dateUnderlines`), not a link's: a
                // click shows its menu.
                if let item = run[DetectedTextAttribute.self] {
                    attributes[detected] = DetectedTextBox(item)
                    attributes[.cursor] = NSCursor.pointingHand
                }
                let piece = NSAttributedString(string: words, attributes: attributes)
                if linked?.url != run.link { endLink() }
                if let url = run.link {
                    linked = (url, (linked?.runs ?? []) + [piece])
                } else {
                    result.append(piece)
                }
            }
            endLink()
            return result
        }

        private static func font(_ size: CGFloat) -> NSFont { .systemFont(ofSize: size) }

        // The theme's colours follow the appearance when drawn.
        static var ink: NSColor { NSColor(Theme.ink) }
        static var secondaryInk: NSColor { NSColor(Theme.secondaryInk) }
        static var userInk: NSColor { NSColor(Theme.userBubbleInk) }
        static var border: NSColor { NSColor(Theme.border) }
        static var codeInk: NSColor { NSColor(Theme.codeInk) }
        static var codeChip: NSColor { NSColor(Theme.codeChip) }
        static var findCurrentInk: NSColor { NSColor(Theme.findCurrentInk) }
    }
#endif
