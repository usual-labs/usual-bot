#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// A text view's links as the pointer and the keyboard leave them: the one under the pointer
    /// (its underline darker, and after a moment its card), the one the mouse is down on (a fill
    /// behind it) and the one Tab stepped to (a ring).
    struct InlineLinkMarks {
        var hovered: NSRange?
        var pressed: NSRange?
        var focused: NSRange?
        /// The link the card is up for.
        var carded: NSRange?
        /// The link a card is about to show for, after the tooltip's delay.
        var waiting: NSRange?
        var card: Task<Void, Never>?
        var tracking: NSTrackingArea?
    }

    extension SelectableTextView {
        /// Each link in the text, where it is and as it was written: listed once for the text as
        /// it is, and again only after the text changes (`textStorage(_:didProcessEditing:…)`).
        var writtenLinks: [(range: NSRange, link: WrittenLink)] {
            if let listedLinks { return listedLinks }
            guard let textStorage else { return [] }
            #if DEBUG
                LinkListCounts.shared.add(self)
            #endif
            var links: [(NSRange, WrittenLink)] = []
            textStorage.enumerateAttribute(
                RichText.writtenLink, in: NSRange(location: 0, length: textStorage.length)
            ) { value, range, _ in
                if let link = value as? WrittenLink { links.append((range, link)) }
            }
            listedLinks = links
            return links
        }

        /// Where the pointer is over this text now; `nil` outside a window.
        var pointerPoint: NSPoint? {
            #if DEBUG
                if let pointerForTests { return pointerForTests }
            #endif
            guard let window else { return nil }
            return convert(window.mouseLocationOutsideOfEventStream, from: nil)
        }

        /// The link under `point`, icon included.
        func writtenLink(at point: NSPoint) -> (range: NSRange, link: WrittenLink)? {
            guard let index = characterIndex(under: point), let textStorage else { return nil }
            var range = NSRange()
            let value = textStorage.attribute(
                RichText.writtenLink, at: index, longestEffectiveRange: &range,
                in: NSRange(location: 0, length: textStorage.length))
            return (value as? WrittenLink).map { (range, $0) }
        }

        /// Gives the icons the states that came, and draws them again: the icons keep their size,
        /// so nothing lays out again, and the selection stays.
        func show(states: [TrackedLink: TrackedLinkStatus]) {
            for (range, link) in writtenLinks {
                guard let icon = link.icon, let tracked = link.link?.tracked, let status = states[tracked],
                    icon.status != status
                else { continue }
                icon.status = status
                layoutManager?.invalidateDisplay(forCharacterRange: range)
            }
        }

        // MARK: Drawing

        private var isDark: Bool { effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua }

        /// Where a link's label is: its range without the icon and the joiner before it.
        private func label(of range: NSRange, _ link: WrittenLink) -> NSRange {
            // The icon, its joiner and the isolate a short label sits in (`RichText.link`).
            let isolated = link.icon != nil && link.link?.label != link.written
            let skip = link.icon == nil ? 0 : isolated ? 3 : 2
            return NSRange(location: range.location + skip, length: max(range.length - skip - (isolated ? 1 : 0), 0))
        }

        /// A rectangle per line `range` runs across, as tall as the words, with the baseline and
        /// the words' size.
        private func lines(of range: NSRange) -> [(rect: NSRect, baseline: CGFloat, size: CGFloat)] {
            guard let layoutManager, let textContainer, let textStorage, NSMaxRange(range) <= textStorage.length
            else { return [] }
            let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            let origin = textContainerOrigin
            var lines: [(NSRect, CGFloat, CGFloat)] = []
            layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { line, _, _, lineGlyphs, _ in
                let part = NSIntersectionRange(glyphs, lineGlyphs)
                guard part.length > 0 else { return }
                var span = layoutManager.boundingRect(forGlyphRange: part, in: textContainer)
                // A label's last glyph can be the line's end, whose space reaches to the margin.
                let last = layoutManager.characterIndexForGlyph(at: NSMaxRange(part) - 1)
                if (textStorage.string as NSString).character(at: last) == 0x20 {
                    span.size.width -=
                        layoutManager.boundingRect(
                            forGlyphRange: NSRange(location: NSMaxRange(part) - 1, length: 1), in: textContainer
                        ).width
                }
                let index = layoutManager.characterIndexForGlyph(at: part.location)
                let font = textStorage.attribute(.font, at: index, effectiveRange: nil) as? NSFont
                let size = font?.pointSize ?? Theme.messageSize
                let baseline = line.minY + layoutManager.location(forGlyphAt: part.location).y
                lines.append((span.offsetBy(dx: origin.x, dy: origin.y), origin.y + baseline, size))
            }
            return lines
        }

        /// A link's box for the fill and the ring: its words' height, 2 pt more to each side and
        /// below, so the underline sits inside.
        private func boxes(of range: NSRange) -> [NSRect] {
            lines(of: range).map { span, baseline, size in
                let scale = size / 15
                let top = baseline - size * 0.95
                return NSRect(
                    x: span.minX - 2 * scale, y: top, width: span.width + 4 * scale,
                    height: baseline + 6 * scale - top)
            }
        }

        /// Each link's underline, a rectangle per line of its label: 1 pt thick, centred 3 pt
        /// below the baseline, at 15 pt.
        var underlines: [(link: NSRange, rect: NSRect)] {
            writtenLinks.flatMap { range, link in underline(of: label(of: range, link)).map { (range, $0) } }
        }

        /// The detected dates and times' underlines: where a link's goes, dotted when drawn.
        var dateUnderlines: [NSRect] {
            guard let textStorage else { return [] }
            var ranges: [NSRange] = []
            textStorage.enumerateAttribute(
                RichText.detected, in: NSRange(location: 0, length: textStorage.length)
            ) { value, range, _ in
                if value != nil { ranges.append(range) }
            }
            return ranges.flatMap(underline(of:))
        }

        private func underline(of range: NSRange) -> [NSRect] {
            lines(of: range).map { span, baseline, size in
                let scale = size / 15
                // On whole pixels, so it's one crisp line rather than two faint ones, and inside
                // the view: the last line's would be clipped at its bottom edge.
                let y = min(baseline + 2.5 * scale, bounds.maxY - scale)
                let rect = NSRect(x: span.minX, y: y, width: span.width, height: scale)
                return window == nil ? rect : backingAlignedRect(rect, options: .alignAllEdgesNearest)
            }
        }

        /// Each link's underline under its label only, 1 pt thick and 3 pt below the baseline, in
        /// the words' ink; behind the link it's down on, a fill; around the one Tab stepped to, a ring.
        func drawLinkMarks(mine: Bool) {
            let dark = isDark
            let ink = mine ? RichText.userInk : RichText.ink
            // A date says "something here", not "a link": dots in the link underline's ink.
            ink.withAlphaComponent(dark ? 0.42 : 0.38).setFill()
            for rect in dateUnderlines {
                for x in stride(from: rect.minX, to: rect.maxX, by: rect.height * 2) {
                    NSRect(x: x, y: rect.minY, width: rect.height, height: rect.height).fill()
                }
            }
            for (range, rect) in underlines {
                let hovered = inlineMarks.hovered == range
                ink.withAlphaComponent(hovered ? (dark ? 0.78 : 0.72) : (dark ? 0.42 : 0.38)).setFill()
                rect.fill()
            }
            if let pressed = inlineMarks.pressed {
                ink.withAlphaComponent(dark ? 0.16 : 0.15).setFill()
                for box in boxes(of: pressed) { NSBezierPath(roundedRect: box, xRadius: 4, yRadius: 4).fill() }
            }
            if let focused = inlineMarks.focused {
                NSColor.controlAccentColor.setStroke()
                for box in boxes(of: focused) {
                    let ring = NSBezierPath(roundedRect: box.insetBy(dx: 2, dy: 2), xRadius: 3, yRadius: 3)
                    ring.lineWidth = 2
                    ring.stroke()
                }
            }
        }

        // MARK: Pointer

        func updateLinkTracking() {
            if let tracking = inlineMarks.tracking { removeTrackingArea(tracking) }
            inlineMarks.tracking = nil
            // `.inVisibleRect`: AppKit keeps the area on the text as it moves (Find's bar, a scroll).
            guard !writtenLinks.isEmpty else { return }
            let area = NSTrackingArea(
                rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
                owner: self)
            addTrackingArea(area)
            inlineMarks.tracking = area
        }

        /// The pointer moved over the text: the link under it darkens its underline and, after the
        /// tooltip's delay, shows its card.
        func pointerMoved(to point: NSPoint?) {
            let under = point.flatMap { writtenLink(at: $0) }
            guard under?.range != inlineMarks.hovered else { return }
            inlineMarks.hovered = under?.range
            needsDisplay = true
            inlineMarks.card?.cancel()
            inlineMarks.waiting = nil
            guard let under, let link = under.link.link, link.hidesAddress(of: under.link.url),
                NSEvent.pressedMouseButtons == 0
            else {
                // A moment to cross the gap onto the card.
                inlineMarks.card = Task { [weak self] in
                    try? await Task.sleep(for: .milliseconds(250))
                    guard !Task.isCancelled, let self, !LinkCardPanel.shared.isPointerInside else { return }
                    LinkCardPanel.shared.hide(for: self)
                }
                return
            }
            armCard(for: under.range)
        }

        /// Shows the card for the link at `range` after the tooltip's delay, if the pointer is
        /// still on it.
        func armCard(for range: NSRange) {
            inlineMarks.card?.cancel()
            inlineMarks.waiting = range
            inlineMarks.card = Task { [weak self] in
                try? await Task.sleep(for: .seconds(TooltipTiming.delay))
                guard !Task.isCancelled, let self, let range = inlineMarks.waiting else { return }
                // The link's range then, not now: a rebuild keeps the wait for the same link
                // under the pointer wherever the new words put it (`show(_:)`).
                inlineMarks.waiting = nil
                guard inlineMarks.hovered == range, NSEvent.pressedMouseButtons == 0,
                    let under = writtenLinks.first(where: { $0.range == range }), let link = under.link.link
                else { return }
                showCard(for: range, url: under.link.url, link: link, status: under.link.icon?.status)
            }
        }

        private func showCard(for range: NSRange, url: URL, link: InlineLink, status: TrackedLinkStatus?) {
            inlineMarks.carded = range
            guard let window, let first = lines(of: range).first, let layoutManager else { return }
            // The line box, not the words': the card sits 6 pt above (or below) the whole line.
            let glyph = layoutManager.glyphIndexForCharacter(at: range.location)
            let line = layoutManager.lineFragmentUsedRect(forGlyphAt: glyph, effectiveRange: nil)
                .offsetBy(dx: textContainerOrigin.x, dy: textContainerOrigin.y)
            let anchor = NSRect(x: first.rect.minX, y: line.minY, width: first.rect.width, height: line.height)
            let inWindow = convert(anchor, to: nil)
            // The conversation's own scroll view, without the header and the bars over its ends:
            // a card near the top goes below the link rather than over the chat's name.
            var scroll = enclosingScrollView
            while let inner = scroll, !(inner is TranscriptScrollView), let outer = inner.superview?.enclosingScrollView
            {
                scroll = outer
            }
            var room = scroll.map { $0.convert($0.bounds, to: nil) } ?? window.contentLayoutRect
            if let scroll {
                let insets = scroll.contentInsets
                room = NSRect(
                    x: room.minX, y: room.minY + insets.bottom, width: room.width,
                    height: max(room.height - insets.top - insets.bottom, 0))
            }
            let card = LinkHoverCard(url: url, link: link, status: status)
            LinkCardPanel.shared.show(
                card, for: self, under: window, anchor: window.convertToScreen(inWindow),
                room: window.convertToScreen(room),
                zoom: first.size / 15
            ) { NSWorkspace.shared.open(url) }
        }

        /// The card went for a key, a click or a scroll somewhere, or the window going: the
        /// pointer is forgotten too, so its next move over a link (where the text is now)
        /// darkens it and waits for its card again, the one it rests on included.
        func cardDismissed() {
            inlineMarks.card?.cancel()
            inlineMarks.waiting = nil
            inlineMarks.carded = nil
            if inlineMarks.hovered != nil {
                inlineMarks.hovered = nil
                needsDisplay = true
            }
        }

        /// Hides the card and forgets the pointer, for a click, a drag or the pointer leaving.
        func endHover() {
            inlineMarks.card?.cancel()
            inlineMarks.waiting = nil
            inlineMarks.carded = nil
            LinkCardPanel.shared.hide(for: self)
            if inlineMarks.hovered != nil {
                inlineMarks.hovered = nil
                needsDisplay = true
            }
        }

        func press(at point: NSPoint) {
            endHover()
            inlineMarks.pressed = writtenLink(at: point)?.range
            if inlineMarks.pressed != nil {
                needsDisplay = true
                displayIfNeeded()
            }
        }

        func release() {
            guard inlineMarks.pressed != nil else { return }
            inlineMarks.pressed = nil
            needsDisplay = true
        }

        // MARK: Keyboard

        /// With keyboard navigation on, Tab and Shift-Tab step through this text's links, and
        /// Return or Space opens the one stepped to. Past the last, Tab goes on to the next view.
        func linkKey(_ event: NSEvent) -> Bool {
            guard NSApp.isFullKeyboardAccessEnabled else { return false }
            let links = writtenLinks.map(\.range)
            switch event.charactersIgnoringModifiers {
            case "\t", "\u{19}":
                let back = event.modifierFlags.contains(.shift) || event.charactersIgnoringModifiers == "\u{19}"
                let index = inlineMarks.focused.flatMap { links.firstIndex(of: $0) }
                let next = index.map { back ? $0 - 1 : $0 + 1 } ?? (back ? links.count - 1 : 0)
                inlineMarks.focused = links.indices.contains(next) ? links[next] : nil
                needsDisplay = true
                return inlineMarks.focused != nil
            case "\r", " ":
                guard let focused = inlineMarks.focused,
                    let link = writtenLinks.first(where: { $0.range == focused })?.link
                else { return false }
                NSWorkspace.shared.open(link.url)
                return true
            default:
                return false
            }
        }

        func loseLinkFocus() {
            guard inlineMarks.focused != nil else { return }
            inlineMarks.focused = nil
            needsDisplay = true
        }

        // MARK: VoiceOver

        /// The words VoiceOver reads: an icon and its joiner are spaces there, never "attachment".
        static func spoken(_ text: String) -> String {
            text.replacingOccurrences(of: "\u{FFFC}", with: " ").replacingOccurrences(of: RichText.joiner, with: " ")
                // The isolate around a short label says nothing; a character still, so ranges hold.
                .replacingOccurrences(of: "\u{2066}", with: "\u{200B}").replacingOccurrences(
                    of: "\u{2069}", with: "\u{200B}")
        }
    }

    extension SelectableTextView: @preconcurrency NSTextStorageDelegate {
        /// The words or their attributes changed, whichever way: the links are listed again when
        /// next asked for. Only this view edits its text, on the main thread.
        func textStorage(
            _ textStorage: NSTextStorage, didProcessEditing editedMask: NSTextStorageEditActions,
            range editedRange: NSRange,
            changeInLength delta: Int
        ) {
            listedLinks = nil
        }
    }

    #if DEBUG
        /// Tests: how many times each text view a test watches listed its links. Other views
        /// aren't counted (`ParseCounts`).
        final class LinkListCounts: @unchecked Sendable {
            static let shared = LinkListCounts()
            private let lock = NSLock()
            private var counts: [ObjectIdentifier: Int] = [:]

            func watch(_ view: NSView) { lock.withLock { counts[ObjectIdentifier(view)] = 0 } }
            func add(_ view: NSView) {
                lock.withLock {
                    if let count = counts[ObjectIdentifier(view)] { counts[ObjectIdentifier(view)] = count + 1 }
                }
            }
            func count(_ view: NSView) -> Int { lock.withLock { counts[ObjectIdentifier(view), default: 0] } }
        }
    #endif
#endif
