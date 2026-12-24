#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// A reply's link card on the Mac: its wait while words stream in, where it goes in a short
    /// window, the pointer after something else hides it, and the links listed once a rebuild.
    @MainActor @Suite(.timeLimit(.minutes(6)))
    struct InlineLinkCardTests {
        private let pull = "https://github.com/usual-demo/docs-site/pull/128"

        private func view(_ markdown: String, width: CGFloat = 500) -> SelectableTextView {
            let view = SelectableTextView()
            view.show(.reply(MarkdownBlock.parse(markdown), size: 15))
            view.frame = NSRect(x: 0, y: 0, width: width, height: view.fittingSize(width: width).height)
            return view
        }

        private func show(_ markdown: String, in view: SelectableTextView) {
            view.show(.reply(MarkdownBlock.parse(markdown), size: 15))
        }

        /// The middle of the link's last letter, where the pointer rests on it.
        private func point(on view: SelectableTextView, link index: Int = 0) throws -> NSPoint {
            let range = try #require(view.writtenLinks.dropFirst(index).first?.range)
            let layout = try #require(view.layoutManager)
            let container = try #require(view.textContainer)
            let glyphs = layout.glyphRange(
                forCharacterRange: NSRange(location: NSMaxRange(range) - 2, length: 1), actualCharacterRange: nil)
            let rect = layout.boundingRect(forGlyphRange: glyphs, in: container)
            return NSPoint(x: rect.midX + view.textContainerOrigin.x, y: rect.midY + view.textContainerOrigin.y)
        }

        private func window(with view: SelectableTextView) -> NSWindow {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView?.addSubview(view)
            return window
        }

        // MARK: The wait

        /// Words after the link leave its wait running: a reply streams in faster than the
        /// tooltip's delay, and starting the wait again each time meant the card never showed.
        @Test func aWaitKeepsGoingAsWordsComeAfterTheLink() throws {
            let text = view("See \(pull)")
            let link = try #require(text.writtenLinks.first?.range)
            text.inlineMarks.hovered = link
            text.armCard(for: link)
            let wait = try #require(text.inlineMarks.card)
            show("See \(pull) for how", in: text)
            show("See \(pull) for how to write", in: text)
            #expect(text.inlineMarks.card == wait && !wait.isCancelled)
            #expect(text.inlineMarks.waiting == link && text.inlineMarks.hovered == link)
            text.endHover()
        }

        /// Words before the link move it: the wait goes on for the same link where it is now,
        /// under the pointer, and its card shows there.
        @Test func aWaitFollowsItsLinkWhenWordsComeBeforeIt() async throws {
            let before = "I read it. See \(pull) today."
            let text = view("See \(pull) today.")
            let window = window(with: text)
            defer {
                text.endHover()
                window.close()
            }
            text.pointerForTests = try point(on: text)
            let link = try #require(text.writtenLinks.first?.range)
            text.inlineMarks.hovered = link
            text.armCard(for: link)
            let wait = try #require(text.inlineMarks.card)
            // The pointer stays where it is; the link comes to rest under it.
            text.pointerForTests = try point(on: view(before))
            show(before, in: text)
            let moved = try #require(text.writtenLinks.first?.range)
            #expect(moved != link)
            #expect(text.inlineMarks.card == wait && text.inlineMarks.waiting == moved)
            #expect(text.inlineMarks.hovered == moved)
            try await poll("the card for the moved link") {
                LinkCardPanel.shared.owner === text && LinkCardPanel.shared.isVisible
            }
            #expect(text.inlineMarks.carded == moved)
        }

        /// The link gone, or the pointer off it after the rebuild, ends the wait.
        @Test func aWaitEndsWithItsLinkOrThePointer() throws {
            let text = view("See \(pull) today.")
            let link = try #require(text.writtenLinks.first?.range)
            text.pointerForTests = try point(on: text)
            text.inlineMarks.hovered = link
            text.armCard(for: link)
            let wait = try #require(text.inlineMarks.card)
            show("See the docs today.", in: text)
            #expect(wait.isCancelled && text.inlineMarks.waiting == nil && text.inlineMarks.hovered == nil)

            // The pointer left during the wait, with no move the text heard of (onto a bar over it).
            show("See \(pull) today.", in: text)
            text.inlineMarks.hovered = link
            text.armCard(for: link)
            let second = try #require(text.inlineMarks.card)
            text.pointerForTests = NSPoint(x: 2, y: 2)
            show("See \(pull) today, and more.", in: text)
            #expect(second.isCancelled && text.inlineMarks.waiting == nil && text.inlineMarks.hovered == nil)

            // A move off the link ends it at once.
            text.pointerForTests = try point(on: text)
            text.inlineMarks.hovered = link
            text.armCard(for: link)
            let third = try #require(text.inlineMarks.card)
            text.pointerMoved(to: NSPoint(x: 2, y: 2))
            #expect(third.isCancelled && text.inlineMarks.waiting == nil)
            text.endHover()
        }

        // MARK: Hidden by something else

        /// A key, a click or a scroll hides the card and can move the text under a still pointer
        /// (⌘F's bar does). The text forgets the pointer, so its next move over the link, the
        /// same one included, waits for the card again.
        @Test func theLinkShowsItsCardAgainAfterSomethingElseHidIt() async throws {
            let text = view("See \(pull) today.")
            let window = window(with: text)
            defer {
                text.endHover()
                window.close()
            }
            let link = try #require(text.writtenLinks.first?.range)
            let on = try point(on: text)
            text.pointerMoved(to: on)
            #expect(text.inlineMarks.waiting == link)
            text.inlineMarks.card?.cancel()
            text.inlineMarks.waiting = nil
            text.inlineMarks.carded = link
            let url = try #require(URL(string: pull))
            let inline = try #require(InlineLink.make(url: url, written: pull))
            LinkCardPanel.shared.show(
                LinkHoverCard(url: url, link: inline, status: nil), for: text, under: window,
                anchor: NSRect(x: 10, y: 10, width: 40, height: 20), room: NSRect(x: 0, y: 0, width: 600, height: 400),
                zoom: 1
            ) {}
            NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
            try await poll("the card hidden") { !LinkCardPanel.shared.isVisible }
            #expect(text.inlineMarks.hovered == nil && text.inlineMarks.carded == nil)
            text.pointerMoved(to: on)
            #expect(text.inlineMarks.hovered == link && text.inlineMarks.waiting == link)
        }

        // MARK: Where it goes

        /// Too short above and below the link: level with its line, beside it, so it covers the
        /// words next to it but not the link, and wholly in the conversation, off the message box.
        @Test func aShortWindowPutsTheCardBesideTheLink() {
            let room = NSRect(x: 0, y: 0, width: 400, height: 100)
            // Before, these were (20, -4) and (20, -64): over the message box under the room.
            let top = NSRect(x: 20, y: 80, width: 40, height: 16)
            let nearTop = LinkCardPanel.frame(anchor: top, room: room, zoom: 1)
            #expect(nearTop == NSRect(x: 66, y: 22, width: 300, height: 78))
            let low = NSRect(x: 20, y: 20, width: 40, height: 16)
            let nearBottom = LinkCardPanel.frame(anchor: low, room: room, zoom: 1)
            #expect(nearBottom == NSRect(x: 66, y: 0, width: 300, height: 78))
            // A link near the right edge has it before the link.
            let right = NSRect(x: 360, y: 40, width: 30, height: 16)
            let wide = NSRect(x: 0, y: 0, width: 700, height: 100)
            #expect(
                LinkCardPanel.frame(anchor: right, room: wide, zoom: 1) == NSRect(x: 54, y: 9, width: 300, height: 78))
            for (anchor, room) in [(top, room), (low, room), (right, wide)] {
                let frame = LinkCardPanel.frame(anchor: anchor, room: room, zoom: 1)
                #expect(room.contains(frame) && !frame.intersects(anchor))
            }
        }

        /// Too narrow for the card beside the link as well: the side with more room, still
        /// inside, over the link as nothing else fits. Too small for the card at all: its
        /// bottom on the room's, so it reaches into the header rather than over the message box.
        @Test func aSmallWindowKeepsTheCardInside() {
            let narrow = NSRect(x: 0, y: 0, width: 320, height: 100)
            let top = NSRect(x: 20, y: 80, width: 40, height: 16)
            let frame = LinkCardPanel.frame(anchor: top, room: narrow, zoom: 1)
            #expect(frame == NSRect(x: 12, y: 0, width: 300, height: 78))
            #expect(narrow.contains(frame))
            let tiny = NSRect(x: 0, y: 40, width: 200, height: 60)
            let squeezed = LinkCardPanel.frame(anchor: NSRect(x: 10, y: 60, width: 40, height: 16), room: tiny, zoom: 1)
            #expect(squeezed.minY == tiny.minY && squeezed.minX == tiny.minX + 8)
        }

        // MARK: The links, listed once

        /// A rebuild lists the message's links once, for the card, the pointer and the tracking
        /// area alike; drawing and a state that comes use that list. A change to the text,
        /// whichever way, lists them again: the list is never the text before.
        @Test func aRebuildListsItsLinksOnce() throws {
            let text = view("I merged \(pull) into main.")
            LinkListCounts.shared.watch(text)
            show("I merged \(pull) into main today.", in: text)
            #expect(LinkListCounts.shared.count(text) == 1)
            _ = text.underlines
            text.show(states: [:])
            _ = text.writtenRichText(in: NSRange(location: 0, length: (text.string as NSString).length))
            #expect(LinkListCounts.shared.count(text) == 1)
            let was = try #require(text.writtenLinks.first?.range)
            text.textStorage?.replaceCharacters(in: NSRange(location: 0, length: 0), with: "Yes. ")
            #expect(text.writtenLinks.first?.range.location == was.location + 5)
            #expect(LinkListCounts.shared.count(text) == 2)
        }
    }
#endif
