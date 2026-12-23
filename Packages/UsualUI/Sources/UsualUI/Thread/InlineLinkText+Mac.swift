#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// A link as the reply wrote it, on its whole range in a text view (icon, joiner and label):
    /// Copy, Reply's quote, Find and VoiceOver read `written`, never the label or the icon.
    final class WrittenLink: NSObject {
        let written: String
        let url: URL
        let link: InlineLink?
        /// The icon drawn before the label, if the link has one.
        let icon: InlineLinkIcon?

        init(written: String, url: URL, link: InlineLink?, icon: InlineLinkIcon?) {
            self.written = written
            self.url = url
            self.link = link
            self.icon = icon
        }
    }

    extension RichText {
        nonisolated static let writtenLink = NSAttributedString.Key("UsualWrittenLink")
        /// Keeps the icon on the line of its label's first word.
        nonisolated static let joiner = "\u{2060}"

        /// A link's runs as they read: an icon and a short label for a web address (`InlineLink`),
        /// the runs as written for anything else, in the words' own colour either way. `runs` are
        /// the link's words with their attributes, `.link` among them.
        static func link(
            _ runs: [NSAttributedString], url: URL, ink: NSColor?, size: CGFloat
        ) -> NSAttributedString {
            let written = runs.map(\.string).joined().replacingOccurrences(of: "\u{2028}", with: "\n")
            let result = NSMutableAttributedString()
            let first = runs[0].attributes(at: 0, effectiveRange: nil)
            let made = InlineLink.make(url: url, written: written)
            var icon: InlineLinkIcon?
            if let made {
                let font = first[.font] as? NSFont ?? .systemFont(ofSize: size)
                let cell = InlineLinkIcon(link: made, font: font, ink: ink)
                icon = cell
                let attachment = NSTextAttachment()
                attachment.attachmentCell = cell
                let attributes: [NSAttributedString.Key: Any] = [.font: font, .attachment: attachment, .link: url]
                result.append(NSAttributedString(string: "\u{FFFC}" + joiner, attributes: attributes))
                if made.label != written {
                    var label = first
                    label.removeValue(forKey: .backgroundColor)
                    result.append(NSAttributedString(string: made.label, attributes: label))
                } else {
                    runs.forEach(result.append)
                }
            } else {
                runs.forEach(result.append)
            }
            let box = WrittenLink(written: written, url: url, link: made, icon: icon)
            result.addAttribute(writtenLink, value: box, range: NSRange(location: 0, length: result.length))
            return result
        }
    }

    /// The text of a range of a text view as written: a shortened link's address in place of its
    /// icon and label, with where each part sits in the text view, so a range in one is a range
    /// in the other. A range that touches a shortened link takes all of it; one in a link's own
    /// words ("the search dashboard") takes just those words.
    struct WrittenText {
        private(set) var string = ""
        private var parts: [(written: NSRange, stored: NSRange, isWhole: Bool)] = []

        init(_ text: NSAttributedString, range: NSRange) {
            let all = text.string as NSString
            text.enumerateAttribute(RichText.writtenLink, in: range) { value, stored, _ in
                guard let link = value as? WrittenLink, link.icon != nil else {
                    add(all.substring(with: stored), stored, isWhole: false)
                    return
                }
                if link.link?.label != link.written {
                    add(link.written, stored, isWhole: true)
                    return
                }
                // The icon and its joiner aren't words; the words after them are as written.
                var start = stored.location
                while start < NSMaxRange(stored), [0xFFFC, 0x2060].contains(all.character(at: start)) { start += 1 }
                add("", NSRange(location: stored.location, length: start - stored.location), isWhole: true)
                let words = NSRange(location: start, length: NSMaxRange(stored) - start)
                add(all.substring(with: words), words, isWhole: false)
            }
        }

        private mutating func add(_ words: String, _ stored: NSRange, isWhole: Bool) {
            let start = (string as NSString).length
            string += words
            parts.append((NSRange(location: start, length: (words as NSString).length), stored, isWhole))
        }

        /// Where `range` of `string` is in the text view.
        func stored(_ range: NSRange) -> NSRange {
            let lower = place(range.location, isEnd: false)
            let upper = max(place(NSMaxRange(range), isEnd: true), lower)
            return NSRange(location: lower, length: upper - lower)
        }

        private func place(_ index: Int, isEnd: Bool) -> Int {
            let part =
                parts.first {
                    isEnd
                        ? index > $0.written.location && index <= NSMaxRange($0.written)
                        : index >= $0.written.location && index < NSMaxRange($0.written)
                } ?? (isEnd ? parts.last : parts.first)
            guard let part else { return 0 }
            if part.isWhole { return isEnd ? NSMaxRange(part.stored) : part.stored.location }
            return part.stored.location + min(max(index - part.written.location, 0), part.stored.length)
        }

        /// What's selected, as written, for Copy and Reply's quote: any link it touches whole.
        static func words(of text: NSAttributedString, in range: NSRange) -> String {
            guard range.length > 0 else { return "" }
            var whole = range
            let all = NSRange(location: 0, length: text.length)
            for end in [range.location, max(NSMaxRange(range) - 1, range.location)] where end < text.length {
                var link = NSRange()
                if text.attribute(RichText.writtenLink, at: end, longestEffectiveRange: &link, in: all) != nil {
                    whole = NSUnionRange(whole, link)
                }
            }
            return WrittenText(text, range: whole).string
        }
    }

    /// A link's icon, inside the text so it wraps, selects and scrolls with its label. Drawn in a
    /// box the same size in every state: a state that arrives changes only the colour and symbol.
    final class InlineLinkIcon: NSTextAttachmentCell {
        let link: InlineLink
        /// Your own bubble's ink, which the icon takes instead of a state's colour.
        let ink: NSColor?
        var status: TrackedLinkStatus?
        private let box: CGFloat
        private let gap: CGFloat
        /// The icon's middle above the baseline: half the cap height for a label that starts
        /// with '#', a digit or a capital, otherwise the middle of the x-height.
        private let middle: CGFloat

        init(link: InlineLink, font: NSFont, ink: NSColor?) {
            self.link = link
            self.ink = ink
            box = (font.pointSize * 13 / 15).rounded(toPlaces: 2)
            gap = font.pointSize * 0.2
            let first = link.label.first
            let tall = first == "#" || first?.isNumber == true || first?.isUppercase == true
            middle = tall ? font.capHeight / 2 : font.xHeight / 2
            super.init(textCell: "")
        }

        @available(*, unavailable)
        required init(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override func cellSize() -> NSSize { NSSize(width: box + gap, height: box) }
        override func cellBaselineOffset() -> NSPoint { NSPoint(x: 0, y: middle - box / 2) }
        override func wantsToTrackMouse() -> Bool { false }

        var symbol: String {
            switch link.kind {
            case .page: "globe"
            case .issue: "smallcircle.filled.circle"
            case .pullRequest, .linearIssue:
                link.tracked.map { TrackedLinkChip.symbol(for: status?.state, link: $0) } ?? "globe"
            }
        }

        var color: NSColor {
            if let ink { return ink }
            switch link.kind {
            case .page, .issue: return NSColor(Theme.secondaryInk)
            case .pullRequest, .linearIssue:
                return NSColor(status?.state == .open ? Theme.openLink : TrackedLinkChip.color(for: status?.state))
            }
        }

        override func draw(withFrame cellFrame: NSRect, in controlView: NSView?) {
            draw(in: cellFrame, middle: cellFrame.midY)
        }

        /// Draws the symbol with its middle at `middle`, down from the top of the view.
        private func draw(in cellFrame: NSRect, middle: CGFloat) {
            // Resolved now, in the text view's appearance.
            let color = color.usingColorSpace(.sRGB) ?? color
            // About 11.5 pt of ink in the 13 pt box at 15 pt: drawn at its own size, which keeps
            // the symbol's shape (scaled into a box, a symbol image drew squeezed).
            let configuration = NSImage.SymbolConfiguration(pointSize: box * 0.88, weight: .medium)
                .applying(.init(paletteColors: [color]))
            guard
                let image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?
                    .withSymbolConfiguration(configuration)
            else { return }
            let size = image.size
            let square = NSRect(x: cellFrame.minX, y: middle - box / 2, width: box, height: box)
            // Centred on the symbol's own drawing (its alignment rectangle, measured from the
            // bottom), not its image, whose room above and below differs from symbol to symbol.
            let ink = image.alignmentRect
            let rect = NSRect(
                x: square.midX - ink.midX, y: square.midY - (size.height - ink.midY), width: size.width,
                height: size.height)
            image.draw(in: rect, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        }

        override func draw(
            withFrame cellFrame: NSRect, in controlView: NSView?, characterIndex charIndex: Int,
            layoutManager: NSLayoutManager
        ) {
            // TextKit placed the box within about a point of `cellBaselineOffset`: the middle is
            // taken from the line's own baseline instead, so it holds at every zoom.
            let glyph = layoutManager.glyphIndexForCharacter(at: charIndex)
            guard let view = controlView as? NSTextView, glyph < layoutManager.numberOfGlyphs else {
                return draw(withFrame: cellFrame, in: controlView)
            }
            let line = layoutManager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            let next = min(glyph + 2, layoutManager.numberOfGlyphs - 1)
            let baseline = view.textContainerOrigin.y + line.minY + layoutManager.location(forGlyphAt: next).y
            draw(in: cellFrame, middle: baseline - self.middle)
        }
    }

    extension InlineLink {
        /// The pull requests and issues a text view's words link to, which it asks about.
        static func tracked(in content: MessageTextContent) -> [TrackedLink] {
            var found: [TrackedLink] = []
            switch content {
            case .reply(let blocks, _):
                for block in blocks {
                    switch block {
                    case .paragraph(let text), .heading(_, let text), .listItem(_, _, let text), .quote(let text):
                        tracked(in: text, into: &found, limit: lookups)
                    default: continue
                    }
                }
            case .cell(let text, _, _, _):
                tracked(in: text, into: &found, limit: lookups)
            case .mine(let text, _, _):
                // Only a message that could name one is read for addresses.
                if text.contains("github.com") || text.contains("linear.app") {
                    tracked(in: Links.detect(in: text), into: &found, limit: lookups)
                }
            case .code:
                break
            }
            return found
        }
    }

    /// Asks the Bot's Hermes for the state of the pull requests and issues a text's links name,
    /// as the chip does: only once the text is in sight, never in the background, again when the
    /// connection comes back. The Bot is the chat's, or in a room the member's.
    struct InlineLinkLookup: ViewModifier {
        let links: [TrackedLink]
        @Binding var states: [TrackedLink: TrackedLinkStatus]
        @Environment(\.trackedLinks) private var store
        @Environment(\.mediaProfile) private var profile
        @Environment(\.gatewayOnline) private var isOnline
        @State private var inSight = false

        func body(content: Content) -> some View {
            if links.isEmpty || store == nil || profile == nil {
                content
            } else {
                content
                    .onInSight { inSight = $0 }
                    .task(id: Key(links: links, profile: profile, isOnline: isOnline, inSight: inSight)) {
                        guard inSight, let store, let profile else { return }
                        for link in links where states[link] == nil {
                            if let known = store.kept(link, profile: profile) {
                                states[link] = known
                            } else if let answer = await store.status(of: link, profile: profile) {
                                guard !Task.isCancelled else { return }
                                states[link] = answer
                            }
                        }
                    }
            }
        }

        private struct Key: Equatable {
            let links: [TrackedLink]
            let profile: String?
            let isOnline: Bool
            let inSight: Bool
        }
    }

    extension Theme {
        /// An open pull request's icon in a reply's words. `online` is too faint on the light
        /// bubble (2.6:1); GitHub's own light green is 4.5:1 on it.
        static let openLink = Color(light: 0x1A7F37, dark: 0x1FA971)
    }

    extension CGFloat {
        fileprivate func rounded(toPlaces places: Int) -> CGFloat {
            let scale = CGFloat(pow(10, Double(places)))
            return (self * scale).rounded() / scale
        }
    }
#endif
