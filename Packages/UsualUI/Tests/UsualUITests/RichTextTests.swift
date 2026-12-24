#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    @MainActor
    struct RichTextTests {
        private let reply = """
            ## Plan

            **Turbopuffer** fits best: see https://hermes.example.com.

            - Index nightly
            - Fall back after 300 ms

            > Keep the old search
            """

        @Test func aReplyIsOneTextAcrossItsBlocks() {
            let text = RichText.reply(MarkdownBlock.parse(reply), size: 15)
            #expect(
                RichText.plain(WrittenText.words(of: text, in: NSRange(location: 0, length: text.length)))
                    == "Plan\nTurbopuffer fits best: see https://hermes.example.com.\n• Index nightly\n• Fall back after 300 ms\nKeep the old search"
            )
            let link = text.attribute(
                .link, at: (text.string as NSString).range(of: "hermes.example.com").location, effectiveRange: nil)
            #expect((link as? URL)?.host == "hermes.example.com")
        }

        @Test func aListsItemsSitCloserThanParagraphs() throws {
            let text = RichText.reply(MarkdownBlock.parse(reply), size: 15)
            func spacing(under words: String) throws -> CGFloat {
                let at = (text.string as NSString).range(of: words).location
                let style = try #require(
                    text.attribute(.paragraphStyle, at: at, effectiveRange: nil) as? NSParagraphStyle)
                return style.paragraphSpacing + style.lineSpacing
            }
            #expect(try spacing(under: "fits best") == Theme.messageBlockSpacing)
            #expect(try spacing(under: "Index nightly") == Theme.messageItemSpacing)
            #expect(try spacing(under: "Fall back") == Theme.messageBlockSpacing)
            #expect(Theme.messageItemSpacing < Theme.messageBlockSpacing)
        }

        @Test func selectingAcrossBlocksCopiesTheWordsAsTheyRead() {
            let view = SelectableTextView()
            view.show(.reply(MarkdownBlock.parse(reply), size: 15))
            let start = (view.string as NSString).range(of: "best").location
            let end = (view.string as NSString).range(of: "nightly")
            view.setSelectedRange(NSRange(location: start, length: NSMaxRange(end) - start))
            #expect(view.selectedWords == "best: see https://hermes.example.com.\n• Index nightly")
        }

        @Test func rightClickingTheSelectionOffersReply() throws {
            let window = FocusWindow.make(width: 400, height: 200)
            let view = SelectableTextView()
            view.frame = NSRect(x: 0, y: 0, width: 400, height: 200)
            window.contentView?.addSubview(view)
            view.show(.mine("Index the docs nightly", size: 15))
            var replying: SelectedWords?
            view.reply = { replying = $0 }
            func rightClick() throws -> NSEvent {
                try #require(
                    NSEvent.mouseEvent(
                        with: .rightMouseDown, location: view.convert(NSPoint(x: 4, y: 8), to: nil), modifierFlags: [],
                        timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                        pressure: 1))
            }
            // Nothing selected: the message's own menu (React, Reply, Copy) shows instead.
            #expect(view.menu(for: try rightClick()) == nil)

            view.setSelectedRange(NSRange(location: 0, length: 5))
            let menu = try #require(view.menu(for: try rightClick()))
            #expect(menu.items.first?.title == "Reply")
            #expect(menu.items.contains { $0.action == #selector(NSText.copy(_:)) })
            #expect(
                !menu.items.contains {
                    $0.action == #selector(NSText.paste(_:)) || $0.submenu != nil && $0.title == "Font"
                })
            view.replyToSelection(nil)
            let words = try #require(replying)
            #expect(words.text == "Index")
            // The words stay selected while you type your reply, even as the field takes focus.
            view.holdsSelection = true
            #expect(window.makeFirstResponder(view))
            #expect(window.makeFirstResponder(nil))
            #expect(view.selectedRange().length == 5)
            // Then they're let go of.
            words.release()
            #expect(view.selectedRange().length == 0)
        }

        @Test func thePointerIsAHandOverReplyAndAnIBeamAroundIt() throws {
            let view = SelectableTextView()
            view.frame = NSRect(x: 0, y: 0, width: 400, height: 200)
            // In a window, as in a conversation: on its own its visible part has no edges.
            let window = NSWindow(
                contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.contentView?.addSubview(view)
            #expect(view.visibleRect == view.bounds)
            // Nothing over the text: the text view's own I-beam.
            #expect(view.pointerRects() == nil)

            // Over the text's second line, and past its leading edge.
            view.button = NSRect(x: -8, y: 20, width: 130, height: 30)
            let rects = try #require(view.pointerRects())
            let hand = rects.filter { $0.cursor == .pointingHand }.map(\.rect)
            #expect(hand == [NSRect(x: 0, y: 20, width: 122, height: 30)])
            let beams = rects.filter { $0.cursor == .iBeam }.map(\.rect)
            #expect(beams.allSatisfy { !$0.intersects(hand[0]) })
            // Together they still cover the text.
            let covered = rects.reduce(0) { $0 + $1.rect.width * $1.rect.height }
            #expect(covered == view.bounds.width * view.bounds.height)

            // Above the text's first line it's off this view, which is all text again.
            view.button = NSRect(x: 40, y: -34, width: 130, height: 30)
            #expect(view.pointerRects() == nil)
        }

        @Test func thePointerIsAHandOverAButtonFloatingOverTheText() throws {
            let view = SelectableTextView()
            view.frame = NSRect(x: 0, y: 0, width: 400, height: 200)
            let window = NSWindow(
                contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.contentView?.addSubview(view)
            #expect(view.pointerRects() == nil)

            // Jump to latest, drawn over the scroll view rather than inside the text.
            let jump = HandArea(frame: NSRect(x: 184, y: 160, width: 32, height: 32))
            window.contentView?.addSubview(jump)
            let rects = try #require(view.pointerRects())
            let hand = rects.filter { $0.cursor == .pointingHand }.map(\.rect)
            #expect(hand == [view.convert(jump.bounds, from: jump)])
            let beams = rects.filter { $0.cursor == .iBeam }.map(\.rect)
            #expect(beams.allSatisfy { !$0.intersects(hand[0]) })
            let covered = rects.reduce(0) { $0 + $1.rect.width * $1.rect.height }
            #expect(covered == view.bounds.width * view.bounds.height)

            jump.removeFromSuperview()
            #expect(view.pointerRects() == nil)
        }

        /// A closed window takes its views with it as it's freed: 0.5.0 crashed here.
        @Test func aHandAreaGoesWithItsWindow() {
            weak var gone: NSWindow?
            autoreleasepool {
                let window = NSWindow(
                    contentRect: NSRect(x: 0, y: 0, width: 200, height: 200), styleMask: [.borderless],
                    backing: .buffered, defer: false)
                window.isReleasedWhenClosed = false
                window.contentView?.addSubview(HandArea(frame: NSRect(x: 0, y: 0, width: 32, height: 32)))
                window.close()
                gone = window
            }
            #expect(gone == nil)
        }

        @Test func aShortMessageIsAsWideAsItsWords() {
            let view = SelectableTextView()
            view.show(.mine("Hi", size: 15))
            let short = view.fittingSize(width: 560)
            #expect(short.width < 40)
            view.show(.mine(String(repeating: "word ", count: 200), size: 15))
            let long = view.fittingSize(width: 560)
            #expect(long.width <= 560)
            #expect(long.height > short.height * 5)
        }

        @Test func aLinkInATableCellIsALinkInATextView() throws {
            let markdown = """
                | Name | Notes |
                | --- | ---: |
                | Docs | see [the limits](https://docs.example.com/limits) |
                """
            guard case .table(let table) = try #require(MarkdownBlock.parse(markdown).first) else {
                Issue.record("Expected a table")
                return
            }
            let cell = table.rows[0][1]
            let view = SelectableTextView()
            view.show(.cell(cell, size: 15, isHeader: false, alignment: .trailing))
            // The text view's own links show the hand and open on a click, as in the rest of a reply.
            // A link keeps its own words, after its icon; copied, it's the words alone.
            #expect(view.string == "see \u{FFFC}\u{2060}the limits")
            view.selectAll(nil)
            #expect(view.selectedWords == "see the limits")
            let at = (view.string as NSString).range(of: "limits").location
            #expect(
                (view.textStorage?.attribute(.link, at: at, effectiveRange: nil) as? URL)?.host == "docs.example.com")
            #expect(view.linkTextAttributes?[.cursor] as? NSCursor == .pointingHand)
            let style = view.textStorage?.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
            #expect(style?.alignment == .right)
        }

        /// The cell is measured in a container as wide as it can be. Right or centred, its words
        /// sit far along that line, and the column mustn't take the line's width for theirs.
        @Test func anAlignedCellIsAsWideAsItsWords() {
            let words = AttributedString("see the limits")
            let view = SelectableTextView()
            view.show(.cell(words, size: 15, isHeader: false, alignment: .leading))
            let leading = view.fittingSize(width: nil)
            #expect(leading.width > 0 && leading.width < TableLayout.widest)
            for alignment in [MarkdownTable.Alignment.center, .trailing] {
                view.show(.cell(words, size: 15, isHeader: false, alignment: alignment))
                #expect(abs(view.fittingSize(width: nil).width - leading.width) <= 1)
                #expect(view.fittingSize(width: 60).width <= 60)
            }
        }

        @Test func rightClickingALinkInACellOffersTheLinksMenu() throws {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 400, height: 200), styleMask: [.titled], backing: .buffered,
                defer: false)
            let view = SelectableTextView()
            let words = try AttributedString(markdown: "see [the limits](https://docs.example.com/limits)")
            view.show(.cell(words, size: 15, isHeader: false, alignment: .trailing))
            view.frame = NSRect(origin: .zero, size: view.fittingSize(width: 400))
            window.contentView?.addSubview(view)
            func rightClick(on words: String) throws -> NSEvent {
                let layout = try #require(view.layoutManager)
                let container = try #require(view.textContainer)
                let range = (view.string as NSString).range(of: words)
                let glyphs = layout.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                let rect = layout.boundingRect(forGlyphRange: glyphs, in: container)
                let point = NSPoint(
                    x: rect.midX + view.textContainerOrigin.x, y: rect.midY + view.textContainerOrigin.y)
                return try #require(
                    NSEvent.mouseEvent(
                        with: .rightMouseDown, location: view.convert(point, to: nil), modifierFlags: [], timestamp: 0,
                        windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
            }
            let menu = try #require(view.menu(for: try rightClick(on: "limits")))
            #expect(menu.items.map(\.title) == ["Open Link", "Copy Link"])
            // Off the link, the message's own menu shows.
            #expect(view.menu(for: try rightClick(on: "see")) == nil)
        }

        @Test func aHeaderCellIsBold() throws {
            let text = RichText.cell(AttributedString("Cost"), size: 15, isHeader: true, alignment: .leading)
            let font = try #require(text.attribute(.font, at: 0, effectiveRange: nil) as? NSFont)
            #expect(NSFontManager.shared.weight(of: font) > NSFontManager.shared.weight(of: .systemFont(ofSize: 15)))
        }
    }
#endif
