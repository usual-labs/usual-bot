#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// A message's words on the Mac, in one AppKit text view: a drag selects across paragraphs,
    /// headings, list items and quotes, as in a web page. With words selected, Reply (its button,
    /// the right-click menu or ⌘L) opens a field under them for what you say to them; Return quotes
    /// them in your next message with your reply under the quote.
    struct MessageText: View {
        let content: MessageTextContent
        @Environment(\.quoteSelection) private var quoteSelection
        @State private var selection: SelectedWords?
        /// The words whose Reply field is open.
        @State private var replying: SelectedWords?
        @State private var reply = ""
        /// The button's size once it's laid out: its words and their size vary.
        @State private var buttonSize = CGSize(width: 90, height: ReplyButton.height)
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        private var foundWords = FoundWords()
        /// Where the first line sits, as last measured.
        @State private var baseline = FirstBaseline()
        /// The states of the pull requests and issues its links name, as they come.
        @State private var states: [TrackedLink: TrackedLinkStatus] = [:]
        /// The window's edges, read again while Reply is open.
        @State private var edges = WindowEdges()

        var body: some View {
            let anchor = quoteSelection == nil || replying != nil ? nil : selection?.anchor
            let button = anchor.map { ReplyButton.frame(over: $0, size: buttonSize) }
            MessageTextView(
                content: content, highlight: foundWords.highlight,
                reply: quoteSelection == nil
                    ? nil
                    : { words in
                        edges.hold(words.room)
                        replying = words
                    },
                holding: replying != nil, button: button, baseline: baseline, states: states
            ) { selection = $0 }
            .modifier(InlineLinkLookup(links: InlineLink.tracked(in: content), states: $states))
            // SwiftUI doesn't ask AppKit's view where its words sit: what lines up with the first
            // line (`StripTime`) would line up with the top.
            .alignmentGuide(.firstTextBaseline) { baseline.offset ?? $0[.top] }
            .overlay {
                if let selection, let button {
                    ReplyButton {
                        edges.hold(selection.room)
                        replying = selection
                    }
                    .onGeometryChange(for: CGSize.self) {
                        $0.size
                    } action: {
                        buttonSize = $0
                    }
                    .position(x: button.midX, y: button.midY)
                    .transition(.opacity)
                }
            }
            .animation(.easeOut(duration: 0.12), value: selection)
            // The edges are for the open Reply only: a chat of these would otherwise keep a
            // window-resize observer on every message.
            .background {
                if replying != nil { WindowEdgesReader(room: edges).accessibilityHidden(true) }
            }
            .popover(item: $replying, attachmentAnchor: .rect(.rect(placement.anchor)), arrowEdge: .bottom) {
                words in
                ReplyField(excerpt: ReplyField.excerpt(of: words.text), note: $reply, width: placement.width) {
                    quoteSelection?(words.text, reply)
                    replying = nil
                }
            }
            // Kept or not, the words are let go of, and the next Reply starts empty.
            .onChange(of: replying) { old, new in
                guard new == nil, let old else { return }
                old.release()
                reply = ""
            }
        }

        private var placement: ReplyPopoverPlacement {
            ReplyPopoverPlacement(
                anchor: replying?.bounds ?? .zero, room: replying == nil ? nil : edges.room,
                width: Theme.zoomed(ReplyPopoverPlacement.width, for: dynamicTypeSize))
        }
    }

    /// Words selected in a message, and where to show Reply: the selection's top, in the text
    /// view's coordinates.
    struct SelectedWords: Equatable, Identifiable {
        let text: String
        let anchor: CGPoint
        /// Around the selected lines, for the Reply field to open under.
        let bounds: CGRect
        /// The window's left and right edges, for the Reply field to stay inside.
        var room: ClosedRange<CGFloat>?
        /// Clears the selection.
        let release: () -> Void

        var id: String { text }

        static func == (lhs: Self, rhs: Self) -> Bool {
            lhs.text == rhs.text && lhs.anchor == rhs.anchor && lhs.bounds == rhs.bounds
        }
    }

    /// A small pill over a selection, as in a coding agent's chat. Solid, with a hairline and a
    /// soft shadow: as glass, the words under it showed through its own.
    private struct ReplyButton: View {
        let action: () -> Void
        static let height: CGFloat = 30

        /// Where it sits in the text view: centred over where the drag ended, just above the
        /// selection's first line, and not far past the text's leading edge.
        static func frame(over anchor: CGPoint, size: CGSize) -> CGRect {
            CGRect(
                x: max(anchor.x - size.width / 2, -8), y: anchor.y - size.height - 4, width: size.width,
                height: size.height)
        }

        var body: some View {
            Button(action: action) {
                HStack(spacing: 6) {
                    Text("Reply")
                    Text("⌘L")
                        .foregroundStyle(Theme.secondaryInk)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                }
                .scaledFont(size: 13, weight: .medium)
                .foregroundStyle(Theme.ink)
                .padding(.leading, 12)
                .padding(.trailing, 6)
                .zoomedFrame(height: Self.height)
                .background(Theme.floating, in: Capsule())
                .overlay(Capsule().strokeBorder(Theme.ink.opacity(0.12), lineWidth: 1))
                .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .shadow(color: .black.opacity(0.18), radius: 6, y: 2)
            .fixedSize()
            .accessibilityHint(Text("Reply to the selected words"))
            .accessibilityLabel(Text("Reply"))
        }
    }

    private struct MessageTextView: NSViewRepresentable {
        let content: MessageTextContent
        /// Find's words, to mark in it.
        let highlight: FindHighlight?
        let reply: ((SelectedWords) -> Void)?
        /// The Reply field is open: the selection stays while you type in it.
        let holding: Bool
        /// Where Reply is drawn over the text.
        let button: CGRect?
        let baseline: FirstBaseline
        let states: [TrackedLink: TrackedLinkStatus]
        let selected: (SelectedWords?) -> Void

        func makeNSView(context: Context) -> SelectableTextView {
            SelectableTextView()
        }

        func updateNSView(_ view: SelectableTextView, context: Context) {
            view.reply = reply
            view.holdsSelection = holding
            view.selected = selected
            view.button = button
            view.show(content)
            view.show(states: states)
            view.mark(highlight)
        }

        func sizeThatFits(_ proposal: ProposedViewSize, nsView view: SelectableTextView, context: Context) -> CGSize? {
            view.show(content)
            let size = view.fittingSize(width: proposal.width)
            baseline.offset = view.firstBaselineOffsetFromTop
            return size
        }
    }

    /// The first line's baseline from the top, measured as SwiftUI sizes the text, for the
    /// alignment guide asked for next. Not watched: it changes only with a new size, which lays
    /// the row out anyway.
    final class FirstBaseline {
        var offset: CGFloat?
    }

    /// Selectable, never editable. Measures itself with a second layout manager on the same text,
    /// so sizing for SwiftUI doesn't disturb what's shown.
    final class SelectableTextView: NSTextView {
        /// Opens the Reply field for the selected words; `nil` where messages can't be replied to.
        var reply: ((SelectedWords) -> Void)?
        /// While the Reply field is open, the selection stays as focus moves into it.
        var holdsSelection = false
        var selected: (SelectedWords?) -> Void = { _ in }
        /// Where Reply is drawn over this text, in its coordinates. The pointer there is the
        /// button's.
        var button: CGRect? {
            didSet { if button != oldValue { window?.invalidateCursorRects(for: self) } }
        }
        private var content: MessageTextContent?
        private let measuring = NSLayoutManager()
        private let measuringContainer = NSTextContainer()
        /// Sizes for the widths SwiftUI asked about, until the text changes.
        private var sizes: [CGFloat: CGSize] = [:]
        /// A detected item's menu, waiting to see whether the click was the first of two.
        private var detectedMenu: Task<Void, Never>?
        /// Find's words in this text, and where they are in it.
        private var highlight: FindHighlight?
        private(set) var found: [NSRange] = []
        /// Its links as the pointer and keyboard leave them (`InlineLinkDrawing+Mac`).
        var inlineMarks = InlineLinkMarks()
        /// `writtenLinks` for the text as it is. Any edit of the text forgets it
        /// (`textStorage(_:didProcessEditing:…)`), so no way of changing the words can leave it stale.
        var listedLinks: [(range: NSRange, link: WrittenLink)]?
        #if DEBUG
            /// Tests: where `pointerPoint` says the pointer is, as a test window never has one.
            var pointerForTests: NSPoint?
        #endif

        init() {
            let storage = NSTextStorage()
            let layout = NSLayoutManager()
            let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
            container.widthTracksTextView = true
            container.lineFragmentPadding = 0
            layout.addTextContainer(container)
            storage.addLayoutManager(layout)
            measuringContainer.lineFragmentPadding = 0
            measuring.addTextContainer(measuringContainer)
            storage.addLayoutManager(measuring)
            super.init(frame: .zero, textContainer: container)
            isEditable = false
            isSelectable = true
            drawsBackground = false
            isRichText = true
            importsGraphics = false
            allowsUndo = false
            usesFindBar = false
            isAutomaticLinkDetectionEnabled = false
            textContainerInset = .zero
            isVerticallyResizable = false
            isHorizontallyResizable = false
            focusRingType = .none
            delegate = self
            storage.delegate = self
            // A view that doesn't clip counts as in sight wherever it is, and one that draws
            // itself is drawn again for it: every message's words, on every frame of a scroll.
            clipsToBounds = true
        }

        /// An `NSTextView` hears of every view's frame change until it finds a clip view to fill
        /// as a scroll view's document (`_anyViewFrameChangedWithNotification:`, then
        /// `_superviewClipViewFrameChanged:`, which sets its `minSize` and resizes it to the
        /// clip). These words never fill one: SwiftUI sizes them. Meanwhile every view SwiftUI
        /// moved was told to every message's text view in the window: a zoom letting ten rows of
        /// a 300-row chat go took 600 ms in a Debug build, almost all of it there. So the holder
        /// (its platform view host, which holds nothing else) doesn't post, and these don't
        /// listen. The text container's width follows this view's own frame notice, which its
        /// container observes and which stays (`MessageTextFrameTests`).
        override func viewDidMoveToSuperview() {
            super.viewDidMoveToSuperview()
            superview?.postsFrameChangedNotifications = false
        }

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            // The card belongs to this text: it goes with it (another chat, a closed window).
            if newWindow !== window { endHover() }
            super.viewWillMove(toWindow: newWindow)
        }

        override func viewDidHide() {
            endHover()
            super.viewDidHide()
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NotificationCenter.default.removeObserver(self, name: NSView.frameDidChangeNotification, object: nil)
        }

        /// AppKit draws the part of a view it counts as visible and keeps the drawing in a layer
        /// of that size: the rest is drawn as it scrolls into sight, and the layer goes as it
        /// leaves. The screen isn't always where a conversation's scroll view is, though: what's
        /// drawn trails a wheel's turn, and AppKit goes on with a trackpad's scroll while the
        /// main thread is busy. There the bubbles showed with no words in them. So the words
        /// count as visible wherever the screen may be (`TranscriptScrollView.shownRect`), and
        /// all of them at once: a message's words are drawn one time, as they come near.
        override var visibleRect: NSRect {
            let seen = super.visibleRect
            guard !asksSeen, let scroll = enclosingScrollView as? TranscriptScrollView, scroll.isShown else {
                return seen
            }
            let near = convert(scroll.shownRect, from: scroll.contentView)
            guard near.intersects(bounds) else { return seen }
            return bounds.height <= Self.whole ? bounds : bounds.intersection(near)
        }

        /// The tallest text drawn whole. A taller one is drawn where the screen may be, as AppKit
        /// would: its layer would be larger than a graphics card takes.
        private static let whole: CGFloat = 4000
        /// What's on screen is being asked for, not what's drawn.
        private var asksSeen = false

        /// What the scroll view shows of the text.
        private var seenRect: NSRect { super.visibleRect }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override init(frame frameRect: NSRect, textContainer container: NSTextContainer?) {
            super.init(frame: frameRect, textContainer: container)
        }

        func show(_ content: MessageTextContent) {
            guard content != self.content, let textStorage else { return }
            self.content = content
            sizes = [:]
            // A link's colour is in the text (`RichText`), where Find's ink for the match shown can
            // take its place: the text view's link colour would win over it. Its underline is
            // drawn under the label only, not the icon (`drawLinkMarks`).
            linkTextAttributes = [.cursor: NSCursor.pointingHand]
            // A link's card says where it goes; the system's tooltip would say it twice.
            displaysLinkToolTips = false
            // The card stays while the link it's for is still there, as it was, wherever the
            // pointer is on the link or the card: a rebuild for a new word or a state keeps it,
            // and one about to show still shows. A rebuild that moves or drops the link hides it.
            let before = writtenLinks
            let old = inlineMarks
            let isMine = LinkCardPanel.shared.owner === self
            inlineMarks = InlineLinkMarks(tracking: inlineMarks.tracking)
            textStorage.setAttributedString(RichText.string(for: content))
            let after = writtenLinks
            func kept(_ range: NSRange?) -> NSRange? {
                guard let range, let was = before.first(where: { $0.range == range }),
                    after.contains(where: { $0.range == range && $0.link.url == was.link.url })
                else { return nil }
                return range
            }
            // The link the pointer was on, if it's still under the pointer: the same address,
            // wherever the new words put it. Words before it move its range, not the link.
            let pointer = pointerPoint
            func underPointer(_ range: NSRange?) -> NSRange? {
                guard let pointer else { return kept(range) }
                guard let range, let was = before.first(where: { $0.range == range }),
                    let under = writtenLink(at: pointer), under.link.url == was.link.url
                else { return nil }
                return under.range
            }
            inlineMarks.hovered = underPointer(old.hovered)
            if isMine {
                inlineMarks.carded = kept(old.carded)
                if inlineMarks.carded == nil { LinkCardPanel.shared.hide(for: self) }
            }
            // A card waiting to show keeps its wait: a reply streaming in rebuilds faster than the
            // tooltip's delay, so starting it again would mean the card never shows.
            if let card = old.card, let waiting = old.waiting, let hovered = inlineMarks.hovered,
                underPointer(waiting) == hovered
            {
                inlineMarks.waiting = hovered
                inlineMarks.card = card
            } else {
                old.card?.cancel()
            }
            updateLinkTracking()
            PerfCounts.textBuilt(hidden: isOutOfSight)
            if highlight != nil { markFound() }
        }

        /// Marks Find's words, or stops marking them.
        func mark(_ highlight: FindHighlight?) {
            guard highlight != self.highlight else { return }
            self.highlight = highlight
            markFound()
        }

        /// Finds `highlight`'s words in the text as it is now. The ink for the match shown is a
        /// temporary attribute and the tints are drawn behind the words (`draw`), so neither lays
        /// the text out again or changes what's copied.
        private func markFound() {
            guard let layoutManager, let textStorage else { return }
            let was = found
            if !was.isEmpty {
                layoutManager.removeTemporaryAttribute(
                    .foregroundColor, forCharacterRange: NSRange(location: 0, length: textStorage.length))
            }
            found = highlight?.ranges(in: textStorage) ?? []
            if highlight?.isCurrent == true {
                for range in found {
                    layoutManager.addTemporaryAttribute(
                        .foregroundColor, value: RichText.findCurrentInk, forCharacterRange: range)
                }
            }
            if !was.isEmpty || !found.isEmpty { needsDisplay = true }
        }

        /// In a conversation kept out of sight, for the timing marks' counts.
        private var isOutOfSight: Bool { (enclosingScrollView as? TranscriptScrollView)?.isShown == false }

        /// As wide as its longest line, up to `width`, and as tall as its lines at that width.
        func fittingSize(width: CGFloat?) -> CGSize {
            // A width of 0 asks for the narrowest; one word a line is no use in a message.
            let width = min(max(width ?? .infinity, 40), 100_000)
            if let size = sizes[width] { return size }
            measuringContainer.size = CGSize(width: width, height: .greatestFiniteMagnitude)
            measuring.ensureLayout(for: measuringContainer)
            PerfCounts.textMeasured(hidden: isOutOfSight)
            let used = measuring.usedRect(for: measuringContainer)
            let size = CGSize(width: min(ceil(used.width), width), height: ceil(used.height))
            sizes[width] = size
            return size
        }

        /// Where the first line sits, for what lines up with it (`StripTime`), as last measured.
        override var firstBaselineOffsetFromTop: CGFloat {
            guard measuring.numberOfGlyphs > 0 else { return super.firstBaselineOffsetFromTop }
            let line = measuring.lineFragmentRect(forGlyphAt: 0, effectiveRange: nil)
            return line.minY + measuring.location(forGlyphAt: 0).y
        }

        // MARK: Selection

        override func setSelectedRanges(
            _ ranges: [NSValue], affinity: NSSelectionAffinity, stillSelecting: Bool
        ) {
            super.setSelectedRanges(ranges, affinity: affinity, stillSelecting: stillSelecting)
            // A drag that started on a link selects: it isn't a press on the link any more.
            if stillSelecting, selectedRange().length > 0 { release() }
            if !stillSelecting { reportSelection() }
            (enclosingScrollView as? TranscriptScrollView)?.selectionChanged(in: self)
        }

        /// One selection in the conversation at a time: clicking elsewhere, or into the message
        /// box, lets go of it. Typing a reply to it doesn't.
        override func resignFirstResponder() -> Bool {
            let resigned = super.resignFirstResponder()
            if resigned, !holdsSelection { setSelectedRange(NSRange(location: selectedRange().location, length: 0)) }
            if resigned { loseLinkFocus() }
            return resigned
        }

        override func setFrameSize(_ newSize: NSSize) {
            rewrapping { super.setFrameSize(newSize) }
            // The lines rewrapped, so the button moves with the selection's first line.
            if selectedRange().length > 0 { reportSelection() }
        }

        /// AppKit keeps the words' first line in sight as they rewrap. That scrolled the whole
        /// conversation when a message above grew or the window was resized, before its scroll
        /// view knew why, so the chat left the NEW line for no reason you could see.
        func rewrapping(_ resize: () -> Void) {
            let was = isRewrapping
            isRewrapping = true
            defer { isRewrapping = was }
            resize()
        }
        private var isRewrapping = false

        /// End and ⌘↓ in a message you selected words in go to the newest message, as anywhere else
        /// in the conversation (`TranscriptScrollView.scrollToEndOfDocument`), not to this one's end.
        override func scrollToEndOfDocument(_ sender: Any?) {
            if let conversation = enclosingScrollView as? TranscriptScrollView {
                conversation.scrollToEndOfDocument(sender)
            } else {
                super.scrollToEndOfDocument(sender)
            }
        }

        override func moveToEndOfDocument(_ sender: Any?) {
            if let conversation = enclosingScrollView as? TranscriptScrollView {
                conversation.scrollToEndOfDocument(sender)
            } else {
                super.moveToEndOfDocument(sender)
            }
        }

        override func scrollToVisible(_ rect: NSRect) -> Bool {
            isRewrapping ? false : super.scrollToVisible(rect)
        }

        /// The selected words, as they'd be pasted: a link as written, whole, wherever the
        /// selection starts or ends in it.
        var selectedWords: String {
            guard let textStorage else { return "" }
            return selectedRanges.map { RichText.plain(WrittenText.words(of: textStorage, in: $0.rangeValue)) }
                .joined(separator: "\n")
        }

        private func reportSelection() {
            let words = currentWords()
            // Later: this can run while SwiftUI updates the view, which mustn't change its state.
            let selected = selected
            Task { @MainActor in selected(words) }
        }

        /// The selection, where Reply sits over it and the lines it covers.
        private func currentWords() -> SelectedWords? {
            let range = selectedRange()
            guard range.length > 0, let layoutManager, let textContainer else { return nil }
            let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            let bounds = layoutManager.boundingRect(forGlyphRange: glyphs, in: textContainer)
            // Over where the drag ended; from the keyboard, over the selection's middle.
            var x = bounds.midX
            if let event = NSApp?.currentEvent, event.window === window,
                [.leftMouseUp, .leftMouseDragged, .leftMouseDown].contains(event.type)
            {
                x = convert(event.locationInWindow, from: nil).x
            }
            return SelectedWords(
                text: selectedWords, anchor: CGPoint(x: min(max(x, 0), self.bounds.width), y: bounds.minY),
                bounds: bounds, room: windowEdges,
                release: { [weak self] in
                    guard let self else { return }
                    setSelectedRange(NSRange(location: NSMaxRange(selectedRange()), length: 0))
                })
        }

        /// ⌘L, with no other modifier.
        static func isReplyKey(_ event: NSEvent) -> Bool {
            event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command
                && event.shortcutCharacters?.lowercased() == "l"
        }

        /// Opens the Reply field under the selection.
        @objc func replyToSelection(_ sender: Any?) {
            guard let reply, let words = currentWords() else { return }
            reply(words)
        }

        override func performKeyEquivalent(with event: NSEvent) -> Bool {
            if Self.isReplyKey(event), reply != nil,
                window?.firstResponder === self, selectedRange().length > 0
            {
                replyToSelection(nil)
                return true
            }
            return super.performKeyEquivalent(with: event)
        }

        /// Right-clicking the selection offers Reply and the text's own commands; a link, Open Link
        /// and Copy Link; a detected date, place, number or path, what it can do; anywhere else,
        /// the message's menu (React, Reply, Copy).
        override func menu(for event: NSEvent) -> NSMenu? {
            let range = selectedRange()
            let point = convert(event.locationInWindow, from: nil)
            let index = characterIndexForInsertion(at: point)
            let inSelection = range.length > 0 && index >= range.location && index <= NSMaxRange(range)
            if !inSelection, let url = link(at: point) { return Self.linkMenu(for: url) }
            if !inSelection, let item = detectedItem(at: point) { return DetectedMenu.menu(for: item) }
            guard inSelection,
                let menu = super.menu(for: event)
            else { return nil }
            if selectionTouchesLink { Self.showWritten(selectedWords, in: menu) }
            Self.dropEditing(from: menu)
            if reply != nil {
                let item = NSMenuItem(
                    title: String(localized: "Reply"), action: #selector(replyToSelection(_:)), keyEquivalent: "l")
                item.keyEquivalentModifierMask = .command
                item.image = NSImage(systemSymbolName: "arrowshape.turn.up.left", accessibilityDescription: nil)
                item.target = self
                menu.insertItem(item, at: 0)
                menu.insertItem(.separator(), at: 1)
            }
            return menu
        }

        /// A click on a detected date, place, number or path shows what it can do, as in Messages.
        /// A drag that starts on one still selects, and so does a double or triple click: the menu
        /// waits out the double-click interval, and another click calls it off.
        override func mouseDown(with event: NSEvent) {
            detectedMenu?.cancel()
            detectedMenu = nil
            let point = convert(event.locationInWindow, from: nil)
            let item = event.clickCount == 1 ? detectedItem(at: point) : nil
            press(at: point)
            // Tracks the drag until the button comes up.
            super.mouseDown(with: event)
            release()
            guard let item, selectedRange().length == 0 else { return }
            detectedMenu = Task { [weak self] in
                try? await Task.sleep(for: .seconds(NSEvent.doubleClickInterval))
                guard !Task.isCancelled, let self, window != nil else { return }
                detectedMenu = nil
                DetectedMenu.menu(for: item).popUp(positioning: nil, at: point, in: self)
            }
        }

        /// The detected item under the pointer.
        private func detectedItem(at point: NSPoint) -> DetectedItem? {
            guard let index = characterIndex(under: point), let storage = textStorage else { return nil }
            return (storage.attribute(RichText.detected, at: index, effectiveRange: nil) as? DetectedTextBox)?.item
        }

        /// The web or mail link under the pointer. A link to a path names a file on the gateway,
        /// which this Mac can't open, so it gets the message's menu.
        private func link(at point: NSPoint) -> URL? {
            guard let index = characterIndex(under: point), let storage = textStorage else { return nil }
            let value = storage.attribute(.link, at: index, effectiveRange: nil)
            let url = (value as? URL) ?? (value as? String).flatMap(URL.init(string:))
            guard let url, let scheme = url.scheme, scheme != "file" else { return nil }
            return url
        }

        /// The character drawn under `point`, if one is.
        func characterIndex(under point: NSPoint) -> Int? {
            guard let layoutManager, let textContainer, textStorage?.length ?? 0 > 0 else { return nil }
            let inContainer = NSPoint(x: point.x - textContainerOrigin.x, y: point.y - textContainerOrigin.y)
            var fraction: CGFloat = 0
            let glyph = layoutManager.glyphIndex(
                for: inContainer, in: textContainer, fractionOfDistanceThroughGlyph: &fraction)
            // Past the end of a line, the nearest glyph isn't under the pointer.
            let glyphRect = layoutManager.boundingRect(
                forGlyphRange: NSRange(location: glyph, length: 1), in: textContainer)
            guard glyphRect.contains(inContainer) else { return nil }
            let index = layoutManager.characterIndexForGlyph(at: glyph)
            guard let storage = textStorage, index < storage.length else { return nil }
            return index
        }

        /// As in a browser: open the link or copy its address, rather than the whole message.
        private static func linkMenu(for url: URL) -> NSMenu {
            let menu = NSMenu()
            let open = NSMenuItem(
                title: String(localized: "Open Link"), action: #selector(LinkAction.open), keyEquivalent: "")
            open.image = NSImage(systemSymbolName: "safari", accessibilityDescription: nil)
            let copy = NSMenuItem(
                title: String(localized: "Copy Link"), action: #selector(LinkAction.copyAddress), keyEquivalent: "")
            copy.image = NSImage(systemSymbolName: "link", accessibilityDescription: nil)
            let target = LinkAction(url: url)
            for item in [open, copy] {
                item.target = target
                // A menu item holds its target weakly; the object keeps it for the menu's life.
                item.representedObject = target
                menu.addItem(item)
            }
            return menu
        }

        /// With a link in the selection: Look Up's and Translate's titles quote the words as
        /// written, not the icon and label AppKit took them from, and the icon is no attachment
        /// to Quick Look.
        static func showWritten(_ words: String, in menu: NSMenu) {
            let shown = words.count > 30 ? String(words.prefix(29)) + "…" : words
            for item in menu.items.reversed() {
                if item.action == #selector(quickLookPreviewItems(_:)) || item.title.hasPrefix("Quick Look") {
                    menu.removeItem(item)
                } else if let open = item.title.firstIndex(of: "\u{201C}"),
                    let close = item.title.lastIndex(of: "\u{201D}"), open < close
                {
                    item.title = String(item.title[...open]) + shown + String(item.title[close...])
                }
            }
        }

        /// Leaves Look Up, Translate, Search, Copy, Share and Speech: the words can't be edited, so
        /// Cut, Paste, Font, Spelling and Substitutions don't apply.
        private static func dropEditing(from menu: NSMenu) {
            let editing: Set<Selector> = [
                #selector(cut(_:)), #selector(paste(_:)), #selector(pasteAsPlainText(_:)),
                #selector(pasteAsRichText(_:)),
            ]
            for item in menu.items.reversed() {
                let drop: Bool
                if let submenu = item.submenu {
                    drop = !submenu.items.contains { $0.action == #selector(startSpeaking(_:)) }
                } else {
                    drop = item.action.map(editing.contains) ?? false
                }
                if drop { menu.removeItem(item) }
            }
            // No separator at either end or two in a row.
            for (index, item) in menu.items.enumerated().reversed() where item.isSeparatorItem {
                let next = index + 1 < menu.items.count ? menu.items[index + 1] : nil
                if index == 0 || next == nil || next?.isSeparatorItem == true { menu.removeItem(item) }
            }
        }

        /// Copies the words as they read, with list markers but no layout tabs, and with a link,
        /// rich text as written: each link's own words or address, linked, never its icon or label.
        override func writeSelection(to pboard: NSPasteboard, types: [NSPasteboard.PasteboardType]) -> Bool {
            if types.contains(.string), selectionTouchesLink {
                let offered = types.filter { [.string, .rtf].contains($0) }
                pboard.declareTypes(offered, owner: nil)
                return offered.allSatisfy { writeSelection(to: pboard, type: $0) }
            }
            let written = super.writeSelection(to: pboard, types: types)
            if written, types.contains(.string) { pboard.setString(selectedWords, forType: .string) }
            return written
        }

        /// ⌘C, drag and Services declare these types and then write each one by itself
        /// (`writeSelection(to:type:)`), not through the call above.
        override var writablePasteboardTypes: [NSPasteboard.PasteboardType] {
            selectionTouchesLink ? [.rtf, .string] : super.writablePasteboardTypes
        }

        override func writeSelection(to pboard: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool {
            if type == .string { return pboard.setString(selectedWords, forType: .string) }
            guard selectionTouchesLink else { return super.writeSelection(to: pboard, type: type) }
            guard type == .rtf else { return false }
            let rich = NSMutableAttributedString()
            for (index, range) in selectedRanges.map(\.rangeValue).enumerated() {
                if index > 0 { rich.append(NSAttributedString(string: "\n")) }
                rich.append(writtenRichText(in: range))
            }
            guard let data = rich.rtf(from: NSRange(location: 0, length: rich.length), documentAttributes: [:])
            else { return false }
            return pboard.setData(data, forType: .rtf)
        }

        /// The text of `range` as rich text, as written: a link it touches whole, in its own words
        /// or its address, with the link on it; the icon and the marks around a label gone.
        func writtenRichText(in range: NSRange) -> NSAttributedString {
            guard let textStorage, range.length > 0 else { return NSAttributedString() }
            var whole = range
            for (link, _) in writtenLinks where NSIntersectionRange(link, range).length > 0 {
                whole = NSUnionRange(whole, link)
            }
            let rich = NSMutableAttributedString(attributedString: textStorage.attributedSubstring(from: whole))
            for (link, box) in writtenLinks.reversed() where NSIntersectionRange(link, whole).length == link.length {
                let local = NSRange(location: link.location - whole.location, length: link.length)
                // The words' own look, from the label's first letter (past the icon and marks).
                let first = min(
                    local.location + (box.icon == nil ? 0 : local.length > 3 ? 3 : 0), NSMaxRange(local) - 1)
                var attributes = rich.attributes(at: first, effectiveRange: nil)
                attributes.removeValue(forKey: .attachment)
                attributes.removeValue(forKey: RichText.writtenLink)
                attributes[.link] = box.url
                let words =
                    box.link?.label == box.written || box.icon == nil
                    ? rich.attributedSubstring(from: local)
                    : NSAttributedString(string: box.written, attributes: attributes)
                let cleaned = NSMutableAttributedString(attributedString: words)
                cleaned.addAttribute(.link, value: box.url, range: NSRange(location: 0, length: cleaned.length))
                cleaned.removeAttribute(.attachment, range: NSRange(location: 0, length: cleaned.length))
                rich.replaceCharacters(in: local, with: cleaned)
            }
            for (index, unit) in Array(rich.string.utf16).enumerated().reversed()
            where [0xFFFC, 0x2060, 0x2066, 0x2069, 0x200B].contains(unit) {
                rich.deleteCharacters(in: NSRange(location: index, length: 1))
            }
            rich.removeAttribute(RichText.writtenLink, range: NSRange(location: 0, length: rich.length))
            return rich
        }

        /// What Look Up, Translate, Share and Speech may read: the words as written, never a
        /// link's icon and short label. Which of them asks here is AppKit's business: only Look
        /// Up's and Translate's menu titles were seen (`menu(for:)` fixes those).
        override func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?)
            -> NSAttributedString?
        {
            guard let textStorage, touchesLink(range) else {
                return super.attributedSubstring(forProposedRange: range, actualRange: actualRange)
            }
            let clamped = NSIntersectionRange(range, NSRange(location: 0, length: textStorage.length))
            actualRange?.pointee = clamped
            return writtenRichText(in: clamped)
        }

        /// What VoiceOver and Speak Selection read of the selection: the words as written.
        override func accessibilitySelectedText() -> String? {
            selectionTouchesLink ? selectedWords : super.accessibilitySelectedText()
        }

        private var selectionTouchesLink: Bool {
            selectedRanges.contains { touchesLink($0.rangeValue) }
        }

        private func touchesLink(_ range: NSRange) -> Bool {
            writtenLinks.contains { NSIntersectionRange($0.range, range).length > 0 }
        }

        // MARK: Pointer

        // A text view shows the I-beam all over itself, by a cursor rectangle and again each time
        // the pointer moves. SwiftUI draws Reply and Jump to Latest over it and sets the
        // pointing hand only as the pointer arrives, so the I-beam came back while it moved across
        // them, or as the text scrolled under them.

        /// With Reply or a `HandArea` over the text, the pointing hand there and the I-beam
        /// around it; `nil` without, when the text view's own I-beam is right.
        func pointerRects() -> [(rect: NSRect, cursor: NSCursor)]? {
            let text = seenRect
            let hands = handRects().map { $0.intersection(text) }.filter { !$0.isEmpty }
            guard !hands.isEmpty else { return nil }
            let beams = hands.reduce([text]) { rects, hand in rects.flatMap { Self.remove(hand, from: $0) } }
            return hands.map { ($0, .pointingHand) } + beams.map { ($0, .iBeam) }
        }

        /// Reply, and every `HandArea` in this window, in this view's coordinates.
        private func handRects() -> [NSRect] {
            let floating = HandArea.all.allObjects.filter { $0.window === window && window != nil }
            return (button.map { [$0] } ?? []) + floating.map { convert($0.bounds, from: $0) }
        }

        /// What's left of `rect` without `hole`, as up to four rectangles.
        private static func remove(_ hole: NSRect, from rect: NSRect) -> [NSRect] {
            let hole = rect.intersection(hole)
            guard !hole.isEmpty else { return [rect] }
            return [
                NSRect(x: rect.minX, y: rect.minY, width: rect.width, height: hole.minY - rect.minY),
                NSRect(x: rect.minX, y: hole.maxY, width: rect.width, height: rect.maxY - hole.maxY),
                NSRect(x: rect.minX, y: hole.minY, width: hole.minX - rect.minX, height: hole.height),
                NSRect(x: hole.maxX, y: hole.minY, width: rect.maxX - hole.maxX, height: hole.height),
            ].filter { !$0.isEmpty }
        }

        override func resetCursorRects() {
            // The I-beam only over what the scroll view shows: cursor rectangles aren't clipped.
            asksSeen = true
            defer { asksSeen = false }
            guard let rects = pointerRects() else { return super.resetCursorRects() }
            for (rect, cursor) in rects { addCursorRect(rect, cursor: cursor) }
        }

        /// VoiceOver is told what the scroll view shows.
        override func accessibilityVisibleCharacterRange() -> NSRange {
            asksSeen = true
            defer { asksSeen = false }
            return super.accessibilityVisibleCharacterRange()
        }

        override func mouseMoved(with event: NSEvent) {
            pointerMoved(to: isUnderHand(event) ? nil : convert(event.locationInWindow, from: nil))
            if isUnderHand(event) { NSCursor.pointingHand.set() } else { super.mouseMoved(with: event) }
        }

        override func mouseExited(with event: NSEvent) {
            super.mouseExited(with: event)
            pointerMoved(to: nil)
        }

        override func keyDown(with event: NSEvent) {
            if !linkKey(event) { super.keyDown(with: event) }
        }

        // MARK: VoiceOver

        // A link's icon and its joiner read as spaces: VoiceOver reads the label and "link".
        // NSTextView's own isn't declared to Swift, so this stands in for it: its words.
        @objc(accessibilityValue) func spokenValue() -> Any? { Self.spoken(string) }

        override func accessibilityString(for range: NSRange) -> String? {
            super.accessibilityString(for: range).map(Self.spoken)
        }

        override func accessibilityAttributedString(for range: NSRange) -> NSAttributedString? {
            guard
                let text = super.accessibilityAttributedString(for: range)?.mutableCopy() as? NSMutableAttributedString
            else { return nil }
            let all = NSRange(location: 0, length: text.length)
            text.removeAttribute(.attachment, range: all)
            for (index, unit) in text.string.utf16.enumerated() where [0xFFFC, 0x2060, 0x2066, 0x2069].contains(unit) {
                text.replaceCharacters(in: NSRange(location: index, length: 1), with: unit > 0x2060 ? "\u{200B}" : " ")
            }
            return text
        }

        override func cursorUpdate(with event: NSEvent) {
            if isUnderHand(event) { NSCursor.pointingHand.set() } else { super.cursorUpdate(with: event) }
        }

        /// Reply belongs to the text with the selection, and can reach over the text above
        /// it; a `HandArea` can be over any text.
        private func isUnderHand(_ event: NSEvent) -> Bool {
            let owner = button == nil ? window?.firstResponder as? SelectableTextView : self
            if let owner, let button = owner.button,
                button.contains(owner.convert(event.locationInWindow, from: nil))
            {
                return true
            }
            return HandArea.all.allObjects.contains {
                $0.window === window && $0.bounds.contains($0.convert(event.locationInWindow, from: nil))
            }
        }

        // MARK: Drawing

        /// A bar down each quote's leading edge, as `MarkdownView` draws one beside a quote.
        override func draw(_ dirtyRect: NSRect) {
            if let textStorage, let layoutManager, textStorage.length > 0 {
                RichText.border.setFill()
                let all = NSRange(location: 0, length: textStorage.length)
                textStorage.enumerateAttribute(RichText.quoteBar, in: all) { value, range, _ in
                    guard value != nil else { return }
                    let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                    var lines = NSRect.null
                    layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { _, used, _, _, _ in
                        lines = lines.union(used)
                    }
                    guard !lines.isNull else { return }
                    let bar = NSRect(
                        x: textContainerOrigin.x, y: textContainerOrigin.y + lines.minY, width: 3, height: lines.height)
                    NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill()
                }
            }
            drawFound()
            drawLinkMarks(mine: { if case .mine = content { true } else { false } }())
            super.draw(dirtyRect)
        }

        /// A tint behind each of Find's words, as tall as the words' own line rather than the
        /// line's spacing, on each line a word runs across.
        private func drawFound() {
            guard let highlight, !found.isEmpty, let layoutManager, let textContainer, let textStorage else { return }
            NSColor(highlight.fill).setFill()
            let origin = textContainerOrigin
            for range in found where NSMaxRange(range) <= textStorage.length {
                let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { line, _, _, lineGlyphs, _ in
                    let part = NSIntersectionRange(glyphs, lineGlyphs)
                    guard part.length > 0 else { return }
                    let span = layoutManager.boundingRect(forGlyphRange: part, in: textContainer)
                    let index = layoutManager.characterIndexForGlyph(at: part.location)
                    let font =
                        textStorage.attribute(.font, at: index, effectiveRange: nil) as? NSFont
                        ?? .systemFont(ofSize: Theme.messageSize)
                    let baseline = line.minY + layoutManager.location(forGlyphAt: part.location).y
                    let rect = NSRect(
                        x: origin.x + span.minX - 1.5, y: origin.y + baseline - font.ascender - 1,
                        width: span.width + 3, height: font.ascender - font.descender + 2)
                    NSBezierPath(roundedRect: rect, xRadius: 3, yRadius: 3).fill()
                }
            }
        }
    }

    /// What the link menu's items do.
    private final class LinkAction: NSObject {
        let url: URL
        init(url: URL) { self.url = url }
        @objc func open() { NSWorkspace.shared.open(url) }
        @objc func copyAddress() {
            NSPasteboard.general.clearContents()
            // A mail link copies as the address, as Safari's Copy Email Address does.
            let text =
                url.scheme == "mailto" ? String(url.absoluteString.dropFirst("mailto:".count)) : url.absoluteString
            NSPasteboard.general.setString(text, forType: .string)
        }
    }

    extension SelectableTextView: NSTextViewDelegate {
        /// Opens web and mail links. A Markdown link to a path names a file on the gateway, which
        /// this Mac can't open.
        func textView(_ textView: NSTextView, clickedOnLink link: Any, at charIndex: Int) -> Bool {
            let url = (link as? URL) ?? (link as? String).flatMap(URL.init(string:))
            if let url, let scheme = url.scheme, scheme != "file" { NSWorkspace.shared.open(url) }
            return true
        }

        /// A click on a link's icon opens the link, as one on its label does.
        func textView(
            _ textView: NSTextView, clickedOn cell: any NSTextAttachmentCellProtocol, in cellFrame: NSRect,
            at charIndex: Int
        ) {
            guard let link = textStorage?.attribute(.link, at: charIndex, effectiveRange: nil) else { return }
            _ = self.textView(textView, clickedOnLink: link, at: charIndex)
        }
    }
#endif
