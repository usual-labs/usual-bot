#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// A reply's links in the Mac's text view: an icon and a short label, read as written.
    @MainActor
    struct InlineLinkTextTests {
        private let pull = "https://github.com/usual-demo/docs-site/pull/128"
        private let page = "https://docs.example.com/write"
        private let dashboard = "https://grafana.example.com/d/8f3a2c/search"

        private var reply: String {
            "I merged \(pull) into main. See [the search dashboard](\(dashboard)) and \(page) today."
        }

        private func view(_ markdown: String, width: CGFloat = 500) -> SelectableTextView {
            let view = SelectableTextView()
            view.show(.reply(MarkdownBlock.parse(markdown), size: 15))
            view.frame = NSRect(x: 0, y: 0, width: width, height: view.fittingSize(width: width).height)
            return view
        }

        @Test func theTextShowsShortLabelsAndKeepsALinksOwnWords() {
            let string = view(reply).string
            #expect(string.contains("\u{FFFC}\u{2060}\u{2066}#128\u{2069} into main"))
            #expect(string.contains("\u{FFFC}\u{2060}the search dashboard"))
            #expect(string.contains("\u{FFFC}\u{2060}\u{2066}docs.example.com/write\u{2069} today"))
            #expect(!string.contains("https://"))
        }

        @Test func copyingGivesTheWordsAsWritten() {
            let view = view(reply)
            let string = view.string as NSString
            let from = string.range(of: "merged").location
            view.setSelectedRange(NSRange(location: from, length: NSMaxRange(string.range(of: "today")) - from))
            #expect(
                view.selectedWords == "merged \(pull) into main. See the search dashboard and \(page) today")
            // Only part of a label still copies the whole address.
            view.setSelectedRange(NSRange(location: string.range(of: "#128").location + 1, length: 2))
            #expect(view.selectedWords == pull)
            view.setSelectedRange(NSRange(location: string.range(of: "search").location, length: 3))
            #expect(view.selectedWords == "the search dashboard")
            #expect(!view.selectedWords.contains("\u{FFFC}") && !view.selectedWords.contains("\u{2060}"))
            // What's pasted is the same words, without the icon in rich text.
            view.setSelectedRange(NSRange(location: from, length: NSMaxRange(string.range(of: "today")) - from))
            let board = NSPasteboard(name: NSPasteboard.Name("InlineLinkTextTests"))
            #expect(view.writeSelection(to: board, types: [.string, .rtf]))
            #expect(board.string(forType: .string) == view.selectedWords)
            // Rich text too, as written (`copyingKeepsRichTextAsWritten`).
            let rich = board.data(forType: .rtf).flatMap { NSAttributedString(rtf: $0, documentAttributes: nil) }
            #expect(rich?.string == view.selectedWords)
        }

        /// ⌘C, drag and Services write each declared type by itself; Look Up, Translate, Share
        /// and Speech read the selection's attributed text. Each gets the words as written.
        @Test func everyWayOutGivesTheWordsAsWritten() throws {
            let view = view(reply)
            let string = view.string as NSString
            let from = string.range(of: "merged").location
            let range = NSRange(location: from, length: NSMaxRange(string.range(of: "into ma")) - from)
            view.setSelectedRange(range)
            #expect(view.writablePasteboardTypes == [.rtf, .string])
            let board = NSPasteboard(name: NSPasteboard.Name("InlineLinkTextTests.type"))
            board.declareTypes(view.writablePasteboardTypes, owner: nil)
            #expect(view.writeSelection(to: board, type: .string))
            #expect(board.string(forType: .string) == "merged \(pull) into ma")
            #expect(view.writeSelection(to: board, type: .rtf))
            #expect(!view.writeSelection(to: board, type: .html))
            let read = try #require(view.attributedSubstring(forProposedRange: range, actualRange: nil))
            #expect(read.string == "merged \(pull) into ma")
            // Words with no link in them copy as AppKit copies them.
            let plain = string.range(of: "into main")
            view.setSelectedRange(plain)
            #expect(view.writablePasteboardTypes != [.string])
            #expect(view.attributedSubstring(forProposedRange: plain, actualRange: nil)?.string == "into main")
        }

        /// The card is its text's: another text's rebuild leaves it, and it goes when its own
        /// link goes or its text leaves the window.
        @Test func theCardGoesWithItsText() throws {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            let mine = view("I merged \(pull) into main.")
            let other = view("See \(page).")
            window.contentView?.addSubview(mine)
            window.contentView?.addSubview(other)
            let panel = LinkCardPanel.shared
            func showCard() throws {
                let url = try #require(URL(string: pull))
                let link = try #require(InlineLink.make(url: url, written: pull))
                panel.show(
                    LinkHoverCard(url: url, link: link, status: nil), for: mine,
                    under: window, anchor: NSRect(x: 10, y: 10, width: 40, height: 20),
                    room: NSRect(x: 0, y: 0, width: 600, height: 400), zoom: 1
                ) {}
            }
            try showCard()
            other.show(.reply(MarkdownBlock.parse("See \(page) again."), size: 15))
            other.endHover()
            #expect(panel.owner === mine && panel.isVisible)
            // A word arriving in its own row keeps it, with the pointer on the card (not the link).
            mine.inlineMarks.carded = try #require(mine.writtenLinks.first?.range)
            mine.show(.reply(MarkdownBlock.parse("I merged \(pull) into main today."), size: 15))
            #expect(panel.owner === mine && panel.isVisible)
            // A card about to show still shows after a word arrives.
            let link = try #require(other.writtenLinks.first?.range)
            // The pointer on it: a rebuild keeps the wait for the link under the pointer.
            let underline = try #require(other.underlines.first { $0.link == link }).rect
            other.pointerForTests = NSPoint(x: underline.midX, y: underline.minY - 6)
            other.inlineMarks.hovered = link
            other.armCard(for: link)
            other.show(.reply(MarkdownBlock.parse("See \(page) again, today."), size: 15))
            #expect(other.inlineMarks.waiting == link && other.inlineMarks.card != nil)
            other.endHover()
            // Its own link changing hides it.
            mine.show(.reply(MarkdownBlock.parse("I merged \(page) into main."), size: 15))
            #expect(panel.owner == nil && !panel.isVisible)
            try showCard()
            mine.removeFromSuperview()
            #expect(panel.owner == nil && !panel.isVisible)
            window.close()
        }

        /// All of `view`'s words copied as rich text, as pasted.
        private func pastedRichText(of view: SelectableTextView, board name: String) throws -> NSAttributedString {
            view.setSelectedRange(NSRange(location: 0, length: (view.string as NSString).length))
            let board = NSPasteboard(name: NSPasteboard.Name(name))
            board.declareTypes([.rtf], owner: nil)
            #expect(view.writeSelection(to: board, type: .rtf))
            let data = try #require(board.data(forType: .rtf))
            return try #require(NSAttributedString(rtf: data, documentAttributes: nil))
        }

        /// Every letter of `words` in `pasted` links to `url`, not just the first.
        private func expectLinked(
            _ pasted: NSAttributedString, _ words: String, to url: String,
            sourceLocation: SourceLocation = #_sourceLocation
        ) {
            let range = (pasted.string as NSString).range(of: words)
            #expect(range.location != NSNotFound, sourceLocation: sourceLocation)
            for at in range.location..<NSMaxRange(range) {
                let value = pasted.attribute(.link, at: at, effectiveRange: nil)
                let linked = value as? URL ?? (value as? String).flatMap(URL.init(string:))
                #expect(
                    linked == URL(string: url), "at \(at - range.location) of \(words)", sourceLocation: sourceLocation)
            }
        }

        /// Rich text as written: bold kept, each link's own words or address linked, nothing invisible.
        @Test func copyingKeepsRichTextAsWritten() throws {
            let view = view("**Merged** \(pull) and [the search dashboard](\(dashboard)) today.")
            let all = NSRange(location: 0, length: (view.string as NSString).length)
            view.setSelectedRange(all)
            #expect(view.writablePasteboardTypes == [.rtf, .string])
            let board = NSPasteboard(name: NSPasteboard.Name("InlineLinkTextTests.rtf"))
            board.declareTypes(view.writablePasteboardTypes, owner: nil)
            #expect(view.writeSelection(to: board, type: .rtf))
            let data = try #require(board.data(forType: .rtf))
            let pasted = try #require(NSAttributedString(rtf: data, documentAttributes: nil))
            #expect(pasted.string == "Merged \(pull) and the search dashboard today.")
            for mark in ["\u{FFFC}", "\u{2060}", "\u{2066}", "\u{2069}", "\u{200B}"] {
                #expect(!pasted.string.contains(mark))
            }
            let bold = pasted.attribute(.font, at: 0, effectiveRange: nil) as? NSFont
            #expect(bold?.fontDescriptor.symbolicTraits.contains(.bold) == true)
            expectLinked(pasted, pull, to: pull)
            expectLinked(pasted, "the search dashboard", to: dashboard)
            // Nothing either side of a link is linked.
            #expect(
                pasted.attribute(.link, at: (pasted.string as NSString).range(of: " and").location, effectiveRange: nil)
                    == nil)
            #expect(
                pasted.attribute(
                    .link, at: (pasted.string as NSString).range(of: " today").location, effectiveRange: nil) == nil)
            // A link that ends the message, and two with nothing between them.
            let ending = try pastedRichText(of: self.view("See \(page)"), board: "InlineLinkTextTests.rtf.end")
            #expect(ending.string == "See \(page)")
            expectLinked(ending, page, to: page)
            let touching = try pastedRichText(
                of: self.view("[one](\(pull))[two](\(page))"), board: "InlineLinkTextTests.rtf.touching")
            #expect(touching.string == "onetwo")
            expectLinked(touching, "one", to: pull)
            expectLinked(touching, "two", to: page)
            #expect(view.writeSelection(to: board, types: [.rtf, .string]))
            #expect(board.string(forType: .string) == "Merged \(pull) and the search dashboard today.")
            // VoiceOver's and Speak Selection's selected text is the same words.
            #expect(view.accessibilitySelectedText() == "Merged \(pull) and the search dashboard today.")
        }

        /// Look Up's and Translate's titles quote the words as written; no Quick Look for an icon.
        @Test func theSelectionsMenuQuotesTheWordsAsWritten() {
            let menu = NSMenu()
            menu.addItem(
                withTitle: "Look Up \u{201C}merged  \u{2060}\u{2066}#128\u{2069} into\u{201D}", action: nil,
                keyEquivalent: "")
            menu.addItem(
                withTitle: "Quick Look Attachment", action: #selector(NSResponder.quickLookPreviewItems(_:)),
                keyEquivalent: "")
            menu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "")
            SelectableTextView.showWritten("merged \(pull) into", in: menu)
            #expect(menu.items.map(\.title) == ["Look Up \u{201C}merged https://github.com/usu…\u{201D}", "Copy"])
        }

        /// A table cell that starts with a link wraps under its label, not its icon.
        @Test func aCellWrapsUnderItsLabel() throws {
            guard case .table(let table) = try #require(MarkdownBlock.parse("| Link |\n| --- |\n| \(page) |").first)
            else {
                Issue.record("Expected a table")
                return
            }
            let text = RichText.cell(table.rows[0][0], size: 15, isHeader: false, alignment: .leading)
            let style = try #require(text.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle)
            let icon = try #require(
                (text.attribute(.attachment, at: 0, effectiveRange: nil) as? NSTextAttachment)?.attachmentCell
                    as? InlineLinkIcon)
            #expect(style.headIndent == icon.cellSize().width)
        }

        @Test func theSystemsLinkTooltipStaysOff() {
            #expect(!view(reply).displaysLinkToolTips)
        }

        @Test func findCountsAndMarksAsWritten() {
            let text = RichText.reply(MarkdownBlock.parse(reply), size: 15)
            let string = text.string as NSString
            let marks = { (query: String) in
                FindHighlight(query: query, isCurrent: true).ranges(in: text).map { string.substring(with: $0) }
            }
            // In an address shown as "#128": the whole link, once, though "docs" is there twice.
            #expect(marks("docs-site") == ["\u{FFFC}\u{2060}\u{2066}#128\u{2069}"])
            #expect(
                marks("docs") == [
                    "\u{FFFC}\u{2060}\u{2066}#128\u{2069}", "\u{FFFC}\u{2060}\u{2066}docs.example.com/write\u{2069}",
                ])
            // A link's own words: just the words.
            #expect(marks("dashboard") == ["dashboard"])
            #expect(marks("#128").isEmpty)
            // As Find counts: a message is counted exactly when it's marked.
            for query in ["docs-site", "dashboard", "grafana", "#128", "write today"] {
                let counted = FindText.reply(MarkdownBlock.parse(reply)).contains {
                    !FindHighlight(query: query, isCurrent: true).ranges(in: $0).isEmpty
                }
                #expect(counted == !marks(query).isEmpty, "\(query)")
            }
        }

        @Test func anIconStaysOnItsLabelsLine() throws {
            let markdown =
                "Merged \(pull), \(pull)/files and \(page) after [the search dashboard](\(dashboard)) went in."
            for width in stride(from: CGFloat(200), through: 560, by: 4) {
                let view = view(markdown, width: width)
                let layout = try #require(view.layoutManager)
                let string = view.string as NSString
                var at = 0
                while case let icon = string.range(
                    of: "\u{FFFC}", range: NSRange(location: at, length: string.length - at)),
                    icon.location != NSNotFound
                {
                    let mine = layout.lineFragmentRect(
                        forGlyphAt: layout.glyphIndexForCharacter(at: icon.location), effectiveRange: nil)
                    let label = layout.lineFragmentRect(
                        forGlyphAt: layout.glyphIndexForCharacter(at: icon.location + 2), effectiveRange: nil)
                    #expect(mine == label, "width \(width)")
                    at = icon.location + 1
                }
            }
        }

        @Test func anIconDoesntMakeItsLineTaller() throws {
            let words = "the docs index now builds every night and the batch size comes from the docs"
            let linked = view("See \(pull) and \(words) and \(page) and \(words) end.", width: 260)
            let plain = view("See #128 and \(words) and docs.example.com/write and \(words) end.", width: 260)
            func heights(_ view: SelectableTextView) throws -> [CGFloat] {
                let layout = try #require(view.layoutManager)
                var heights: [CGFloat] = []
                layout.enumerateLineFragments(forGlyphRange: NSRange(location: 0, length: layout.numberOfGlyphs)) {
                    line, _, _, _, _ in heights.append(line.height)
                }
                return heights
            }
            let lines = try heights(linked)
            #expect(lines.count >= 3)
            // A paragraph's last line has no line spacing under it.
            #expect(Set(lines.dropLast()) == [23], "\(lines)")
            #expect(Set(lines) == Set(try heights(plain)))
        }

        @Test func theUnderlineIsUnderTheLabelNotTheIcon() throws {
            let view = view("I merged \(pull) into main.\n\nThe last line.")
            let layout = try #require(view.layoutManager)
            let container = try #require(view.textContainer)
            let label = (view.string as NSString).range(of: "#128")
            let first = layout.boundingRect(
                forGlyphRange: layout.glyphRange(
                    forCharacterRange: NSRange(location: label.location, length: 1), actualCharacterRange: nil),
                in: container)
            let underline = try #require(view.underlines.first?.rect)
            #expect(abs(underline.minX - first.minX) < 0.01)
            #expect(underline.height == 1)
            // 3 pt under the baseline, 1 pt thick.
            let baseline =
                layout.lineFragmentRect(forGlyphAt: 0, effectiveRange: nil).minY + layout.location(forGlyphAt: 0).y
            #expect(abs(underline.midY - (baseline + 3)) < 0.01)
            // On the last line it's drawn whole, inside the view: up to half a point higher.
            let last = self.view("Re-run once \(pull)")
            let bottom = try #require(last.underlines.last?.rect)
            #expect(bottom.maxY <= last.bounds.maxY)
            #expect(bottom.height == 1)
            // No underline attribute anywhere: the icon would get one.
            #expect(view.linkTextAttributes?[.underlineStyle] == nil)
        }

        @Test func theIconCentresOnTheLabelsLetters() throws {
            let view = view("See \(pull) and \(page).")
            let storage = try #require(view.textStorage)
            let font = NSFont.systemFont(ofSize: 15)
            var middles: [CGFloat] = []
            var widths: [CGFloat] = []
            storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, _, _ in
                guard let cell = (value as? NSTextAttachment)?.attachmentCell as? InlineLinkIcon else { return }
                middles.append(cell.cellBaselineOffset().y + cell.cellSize().height / 2)
                widths.append(cell.cellSize().width)
                #expect(abs(cell.cellSize().width - (cell.bearing + cell.inkWidth + cell.gap)) < 0.001)
                #expect(cell.inkWidth > 0 && cell.inkWidth <= 13)
                for state in [TrackedLinkStatus.State.open, .merged, .closed, .draft] {
                    let before = cell.cellSize()
                    cell.status = TrackedLinkStatus(state: state, name: "", title: "")
                    #expect(cell.cellSize() == before)
                    if let ink = InlineLinkIcon.ink(of: cell.symbol, box: 13, kind: cell.link.kind) {
                        #expect(ink.width <= cell.inkWidth + 0.001)
                    }
                }
                cell.status = nil
                #expect(cell.cellSize().height == 13)
            }
            // Each box as wide as its own ink, measured, plus the bearing before and the gap to the
            // label, the same whatever state comes: the pull request's narrow arrows leave no more
            // room than the globe.
            #expect(widths.count == 2)
            #expect(widths[0] < widths[1], "\(widths)")
            // "#128" on half the cap height, "docs…" on the x-height's middle.
            #expect(middles.count == 2)
            #expect(abs(middles[0] - font.capHeight / 2) < 0.01)
            #expect(abs(middles[1] - font.xHeight / 2) < 0.01)
        }

        @Test func aStateThatComesKeepsTheSelection() throws {
            let view = view("Re-run once \(pull) is reviewed.")
            view.setSelectedRange(NSRange(location: 0, length: 6))
            let link = TrackedLink.pullRequest(owner: "usual-demo", repo: "docs-site", number: 128)
            let icon = try #require(view.writtenLinks.first?.link.icon)
            #expect(icon.status == nil)
            #expect(icon.symbol == "arrow.triangle.pull")
            let height = view.frame.height
            view.show(states: [link: TrackedLinkStatus(state: .open, name: "Open", title: "Backfill")])
            #expect(view.selectedRange() == NSRange(location: 0, length: 6))
            #expect(icon.status?.state == .open)
            #expect(view.fittingSize(width: 500).height == height)
            #expect(icon.color == NSColor(Theme.openLink))
            view.show(states: [link: TrackedLinkStatus(state: .merged, name: "Merged", title: "Backfill")])
            #expect(icon.symbol == "arrow.triangle.merge")
        }

        @Test func yourBubblesIconsTakeItsInk() throws {
            let view = SelectableTextView()
            view.show(.mine("Can you look at \(pull) before Friday?", size: 15))
            #expect(view.string.contains("\u{FFFC}\u{2060}\u{2066}#128\u{2069} before"))
            let icon = try #require(view.writtenLinks.first?.link.icon)
            icon.status = TrackedLinkStatus(state: .merged, name: "Merged", title: "")
            #expect(icon.color == RichText.userInk)
            #expect(InlineLink.tracked(in: .mine("Can you look at \(pull)?", size: 15)).count == 1)
        }

        @Test func voiceOverReadsTheLabelNotAnAttachment() throws {
            let view = view("I merged \(pull) into main.")
            let value = try #require(view.accessibilityValue() as? String)
            // One character for each stored one, so VoiceOver's ranges hold; the isolate is silent.
            #expect(value.replacingOccurrences(of: "\u{200B}", with: "").contains("#128 into main"))
            #expect((value as NSString).length == (view.string as NSString).length)
            #expect(!value.contains("\u{FFFC}") && !value.contains("\u{2060}") && !value.contains("\u{2066}"))
            let all = NSRange(location: 0, length: (view.string as NSString).length)
            let attributed = try #require(view.accessibilityAttributedString(for: all))
            #expect(!attributed.string.contains("\u{FFFC}"))
            #expect(attributed.string.count == view.string.count)
        }

        @Test func aTextAsksAboutAtMostSixLinksEachOnce() {
            let pulls = (1...8).map { "https://github.com/acme/web/pull/\($0)" }
            let markdown = "\(pulls.joined(separator: " ")) and again \(pulls[0])"
            let links = InlineLink.tracked(in: .reply(MarkdownBlock.parse(markdown), size: 15))
            #expect(links == (1...6).map { .pullRequest(owner: "acme", repo: "web", number: $0) })
        }

        @Test func theCardSitsAboveTheLineOrBelowWithoutRoom() {
            let room = NSRect(x: 0, y: 0, width: 800, height: 600)
            let line = NSRect(x: 100, y: 300, width: 40, height: 18)
            let above = LinkCardPanel.frame(anchor: line, room: room, zoom: 1)
            #expect(above == NSRect(x: 100, y: 324, width: 300, height: 78))
            let high = NSRect(x: 700, y: 560, width: 40, height: 18)
            let below = LinkCardPanel.frame(anchor: high, room: room, zoom: 1)
            #expect(below == NSRect(x: 492, y: 476, width: 300, height: 78))
        }

        @Test func theCardSaysWhatTheLinkIs() throws {
            let url = URL(string: pull)!
            let link = try #require(InlineLink.make(url: url, written: pull))
            let merged = TrackedLinkStatus(state: .merged, name: "Merged", title: "Build the docs index every night")
            #expect(LinkHoverCard.stateLine(link, merged, url: url) == "Merged · PR #128")
            #expect(LinkHoverCard.stateLine(link, nil, url: url) == "PR #128")
            #expect(LinkHoverCard.title(link, merged, url: url) == "Build the docs index every night")
            #expect(LinkHoverCard.place(link, url: url) == "github.com/usual-demo/docs-site")
            let web = URL(string: page)!
            let site = try #require(InlineLink.make(url: web, written: page))
            #expect(LinkHoverCard.stateLine(site, nil, url: web) == "docs.example.com")
            #expect(LinkHoverCard.title(site, nil, url: web) == page)
            #expect(LinkHoverCard.place(site, url: web) == nil)
            // A page's address past two lines is cut in its middle.
            let long = URL(
                string: "https://search-metrics.example.com/reports/weekly/latency/" + String(repeating: "p", count: 60)
            )!
            let longLink = try #require(InlineLink.make(url: long, written: long.absoluteString))
            let cut = try #require(LinkHoverCard.title(longLink, nil, url: long))
            #expect(
                cut.count == LinkHoverCard.longestAddress + 1 && cut.contains("…") && cut.hasPrefix("https://search"))
        }

        /// A detected date (here any detected words) is drawn with dots where a link's underline goes, not with AppKit's underline.
        @Test func aDateIsDottedNotUnderlinedAsALink() throws {
            let source = "Send it before Friday, after \(pull)."
            let item = DetectedItem(text: "before Friday", kind: .phone("before Friday"))
            let view = SelectableTextView()
            view.show(
                .reply(DetectedText.marked(MarkdownBlock.parse(source), source: source, items: [item]), size: 15))
            view.frame = NSRect(x: 0, y: 0, width: 500, height: view.fittingSize(width: 500).height)
            let storage = try #require(view.textStorage)
            var underlined = false
            storage.enumerateAttribute(.underlineStyle, in: NSRange(location: 0, length: storage.length)) {
                value, _, _ in
                if value != nil { underlined = true }
            }
            #expect(!underlined)
            let date = try #require(view.dateUnderlines.first)
            let link = try #require(view.underlines.first?.rect)
            #expect(date.height == link.height)
            #expect(abs(date.minY - link.minY) < 0.01)
        }

        /// In a table's cell an address breaks only between its parts.
        @Test func aCellBreaksAnAddressBetweenItsParts() throws {
            guard case .table(let table) = try #require(MarkdownBlock.parse("| Link |\n| --- |\n| \(page) |").first)
            else {
                Issue.record("Expected a table")
                return
            }
            let cell = SelectableTextView()
            cell.show(.cell(table.rows[0][0], size: 15, isHeader: false, alignment: .leading))
            #expect(cell.string.contains("docs.\u{200B}example.\u{200B}com/\u{200B}write"))
            cell.setSelectedRange(NSRange(location: 0, length: (cell.string as NSString).length))
            #expect(cell.selectedWords == page)
            // Prose keeps the label as it is.
            #expect(view(page).string.hasSuffix("docs.example.com/write\u{2069}"))
        }
    }
#endif
