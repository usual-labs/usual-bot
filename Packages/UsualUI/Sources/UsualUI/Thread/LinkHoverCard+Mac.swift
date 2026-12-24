#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// What a link in a reply is, over it after the tooltip's delay: a pull request's state, title
    /// and repository; a page's site and full address. Nothing is fetched for a page.
    struct LinkHoverCard: View {
        let url: URL
        let link: InlineLink
        let status: TrackedLinkStatus?
        var zoom: CGFloat = 1

        static let size = CGSize(width: 300, height: 78)
        /// About what two lines of the card's title hold.
        static let longestAddress = 72

        var body: some View {
            VStack(alignment: .leading, spacing: 3 * zoom) {
                HStack(spacing: 5 * zoom) {
                    Image(systemName: symbol)
                        .font(.system(size: 11 * zoom, weight: .semibold))
                        .foregroundStyle(color)
                    Text(verbatim: Self.stateLine(link, status, url: url))
                }
                .font(.system(size: 12 * zoom))
                .foregroundStyle(Theme.secondaryInk)
                if let title = Self.title(link, status, url: url) {
                    Text(verbatim: title)
                        .font(.system(size: 13 * zoom, weight: .semibold))
                        .foregroundStyle(Theme.ink)
                        .truncationMode(.middle)
                        // A page's address may take two lines (`title` cuts a longer one).
                        .lineLimit(link.kind == .page ? 2 : 1)
                }
                if let place = Self.place(link, url: url) {
                    Text(verbatim: place)
                        .font(.system(size: 12 * zoom))
                        .foregroundStyle(Theme.secondaryInk)
                        .truncationMode(.middle)
                }
            }
            .lineLimit(1)
            .padding(.vertical, 11 * zoom)
            .padding(.horizontal, 13 * zoom)
            .frame(
                width: Self.size.width * zoom, height: Self.size.height * zoom, alignment: .leading
            )
            .background {
                RoundedRectangle(cornerRadius: 10 * zoom, style: .continuous)
                    .fill(Theme.floating)
                    .overlay {
                        RoundedRectangle(cornerRadius: 10 * zoom, style: .continuous)
                            .strokeBorder(Theme.cardOnGlassEdge, lineWidth: 1)
                    }
                    .shadow(color: .black.opacity(0.16), radius: 6, y: 2)
            }
            .accessibilityElement(children: .combine)
        }

        private var symbol: String {
            switch link.kind {
            case .page: "globe"
            case .issue: "smallcircle.filled.circle"
            case .pullRequest, .linearIssue:
                link.tracked.map { TrackedLinkChip.symbol(for: status?.state, link: $0) } ?? "globe"
            }
        }

        private var color: Color {
            switch link.kind {
            case .page, .issue: Theme.secondaryInk
            case .pullRequest, .linearIssue:
                status?.state == .open ? Theme.openLink : TrackedLinkChip.color(for: status?.state)
            }
        }

        /// "Merged · PR #128", "PR #128" with no state yet, "Issue #254", or a page's site.
        static func stateLine(_ link: InlineLink, _ status: TrackedLinkStatus?, url: URL) -> String {
            let name =
                switch link.kind {
                case .pullRequest, .linearIssue: link.tracked?.label ?? link.label
                case .issue: String(localized: "Issue \(issueNumber(url))")
                case .page: host(url)
                }
            guard let status else { return name }
            return "\(status.name) · \(name)"
        }

        /// The title, once Hermes said it; a page's full address, cut in its middle past what two
        /// lines hold.
        static func title(_ link: InlineLink, _ status: TrackedLinkStatus?, url: URL) -> String? {
            if link.kind == .page {
                let address = url.absoluteString
                return address.count > longestAddress
                    ? String(address.prefix(longestAddress / 2)) + "…" + String(address.suffix(longestAddress / 2))
                    : address
            }
            return status.map(\.title).flatMap { $0.isEmpty ? nil : $0 }
        }

        /// A pull request's or issue's repository: "github.com/usual-demo/docs-site".
        static func place(_ link: InlineLink, url: URL) -> String? {
            guard link.kind != .page else { return nil }
            let parts = url.pathComponents.filter { $0 != "/" }.prefix(link.kind == .linearIssue ? 1 : 2)
            return ([host(url)] + parts).joined(separator: "/")
        }

        private static func host(_ url: URL) -> String {
            let host = url.host(percentEncoded: false)?.lowercased() ?? ""
            return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        }

        private static func issueNumber(_ url: URL) -> String {
            "#" + (url.pathComponents.filter { $0 != "/" }.dropFirst(3).first ?? "")
        }
    }

    /// The card's window: over the conversation, so no row or bubble clips it, and its own place
    /// for the pointer, so the text under it doesn't show the I-beam. It goes on a click anywhere,
    /// a scroll, Esc, the window losing focus, or the pointer leaving both it and the link.
    @MainActor final class LinkCardPanel: NSPanel {
        static let shared = LinkCardPanel()
        /// Room around the card for its shadow.
        static let inset: CGFloat = 12
        /// Between the card and the link's line.
        static let gap: CGFloat = 6

        private(set) var isPointerInside = false
        /// The text view whose link the card is for: only it hides or replaces the card, so a
        /// row rebuilt elsewhere (a reply streaming in) leaves it be.
        private(set) weak var owner: NSView?
        private var monitor: Any?
        private var resigned: [any NSObjectProtocol] = []
        private var open: () -> Void = {}

        private init() {
            super.init(
                contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
            isOpaque = false
            backgroundColor = .clear
            hasShadow = false
            isReleasedWhenClosed = false
            hidesOnDeactivate = true
            animationBehavior = .none
            becomesKeyOnlyIfNeeded = true
            collectionBehavior = [.transient, .ignoresCycle, .fullScreenAuxiliary]
            // VoiceOver reads the link's own words and state in the text.
            setAccessibilityElement(false)
        }

        override var canBecomeKey: Bool { false }

        /// Where the card goes for a link whose line box is `anchor` (left edge on the icon),
        /// within `room` (the conversation, never the message box or the header), in screen
        /// points: 6 pt above the line, or below it where there's no room above. In a window too
        /// short for either, beside the link on its line, over the words next to it but not the
        /// link; in one too narrow for that as well, on the side with more room, over the link.
        /// Always wholly inside `room` where the card fits in it. The card's own frame, without
        /// the shadow's inset.
        static func frame(anchor: NSRect, room: NSRect, zoom: CGFloat) -> NSRect {
            let size = NSSize(width: LinkHoverCard.size.width * zoom, height: LinkHoverCard.size.height * zoom)
            let margin: CGFloat = 8
            /// `value` moved into `low...high`, or to `low` where the card is too big for the room.
            func clamp(_ value: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat {
                high < low ? low : min(max(value, low), high)
            }
            let above = anchor.maxY + gap
            let below = anchor.minY - gap - size.height
            func fits(_ y: CGFloat) -> Bool { y >= room.minY && y + size.height <= room.maxY }
            let x = clamp(anchor.minX, room.minX + margin, room.maxX - margin - size.width)
            if fits(above) { return NSRect(origin: NSPoint(x: x, y: above), size: size) }
            if fits(below) { return NSRect(origin: NSPoint(x: x, y: below), size: size) }
            // Too short above and below: level with the line, after the link or before it.
            let level = clamp(anchor.midY - size.height / 2, room.minY, room.maxY - size.height)
            let after = anchor.maxX + gap
            if after + size.width <= room.maxX - margin {
                return NSRect(origin: NSPoint(x: after, y: level), size: size)
            }
            let before = anchor.minX - gap - size.width
            if before >= room.minX + margin { return NSRect(origin: NSPoint(x: before, y: level), size: size) }
            let y = room.maxY - anchor.maxY >= anchor.minY - room.minY ? above : below
            return NSRect(
                origin: NSPoint(x: x, y: clamp(y, room.minY, room.maxY - size.height)), size: size)
        }

        func show(
            _ card: LinkHoverCard, for owner: NSView, under window: NSWindow, anchor: NSRect, room: NSRect,
            zoom: CGFloat, open: @escaping () -> Void
        ) {
            self.owner = owner
            self.open = open
            var card = card
            card.zoom = zoom
            let frame = Self.frame(anchor: anchor, room: room, zoom: zoom)
            let host = NSHostingView(rootView: CardButton(card: card) { [weak self] in self?.clicked() })
            let content = CardHolder { [weak self] inside in self?.pointer(inside: inside) }
            host.frame = NSRect(origin: NSPoint(x: Self.inset, y: Self.inset), size: frame.size)
            content.addSubview(host)
            contentView = content
            setFrame(frame.insetBy(dx: -Self.inset, dy: -Self.inset), display: true)
            appearance = window.effectiveAppearance
            if parent !== window {
                parent?.removeChildWindow(self)
                window.addChildWindow(self, ordered: .above)
            }
            orderFront(nil)
            watch(window)
        }

        /// Hides the card if it's `owner`'s.
        func hide(for owner: NSView) {
            if self.owner === owner { hide() }
        }

        func hide() {
            owner = nil
            open = {}
            guard isVisible || parent != nil || monitor != nil else { return }
            parent?.removeChildWindow(self)
            orderOut(nil)
            isPointerInside = false
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
            resigned.forEach(NotificationCenter.default.removeObserver)
            resigned = []
        }

        private func watch(_ window: NSWindow) {
            if monitor == nil {
                monitor = NSEvent.addLocalMonitorForEvents(
                    matching: [.scrollWheel, .leftMouseDown, .rightMouseDown, .keyDown]
                ) { [weak self] event in
                    guard let self else { return event }
                    if event.window === self, event.type == .leftMouseDown { return event }
                    // Any key may change what's under the card (another chat, Find, the message
                    // box), so the card goes and the key goes on where it was going: Esc too.
                    dismiss()
                    return event
                }
            }
            if resigned.isEmpty {
                let center = NotificationCenter.default
                let hide: @Sendable (Notification) -> Void = { [weak self] _ in
                    MainActor.assumeIsolated { self?.dismiss() }
                }
                resigned = [
                    center.addObserver(
                        forName: NSWindow.didResignKeyNotification, object: window, queue: .main, using: hide),
                    center.addObserver(
                        forName: NSApplication.didResignActiveNotification, object: nil, queue: .main, using: hide),
                ]
            }
        }

        /// Hides the card for something that happened elsewhere, and tells its text: what was
        /// under the pointer may have moved (Find's bar, a scroll), and the link it still rests
        /// on shows its card again when the pointer next moves.
        private func dismiss() {
            let owner = owner as? SelectableTextView
            hide()
            owner?.cardDismissed()
        }

        private func clicked() {
            // Only while the text it's for is still in the window: never another chat's link.
            if owner?.window != nil { open() }
            hide()
        }

        private func pointer(inside: Bool) {
            isPointerInside = inside
            if !inside { hide() }
        }

        private struct CardButton: View {
            let card: LinkHoverCard
            let action: () -> Void
            var body: some View {
                Button(action: action) { card }
                    .buttonStyle(.clickable(.plain))
            }
        }

        /// Says when the pointer comes onto the card and leaves it.
        private final class CardHolder: NSView {
            let inside: (Bool) -> Void
            init(inside: @escaping (Bool) -> Void) {
                self.inside = inside
                super.init(frame: .zero)
                autoresizesSubviews = true
            }

            @available(*, unavailable)
            required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

            override func updateTrackingAreas() {
                super.updateTrackingAreas()
                trackingAreas.forEach(removeTrackingArea)
                addTrackingArea(
                    NSTrackingArea(
                        rect: bounds.insetBy(dx: LinkCardPanel.inset, dy: LinkCardPanel.inset),
                        options: [.mouseEnteredAndExited, .activeAlways], owner: self))
            }

            override func mouseEntered(with event: NSEvent) { inside(true) }
            override func mouseExited(with event: NSEvent) { inside(false) }
        }
    }
#endif
