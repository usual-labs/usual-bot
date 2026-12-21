#if os(macOS)
    import AppKit
    import SwiftUI

    /// Under the window's toolbar, its own area (not a message's) is the title bar's empty space.
    final class TranscriptScrollView: NSScrollView, TitleBarBackground {
        var changed: (ConversationViewport) -> Void = { _ in }
        var scrollingByHand: (Bool) -> Void = { _ in }
        var marked: () -> Void = {}
        var clicked: () -> Void = {}
        /// A kept chat shown again, told before the scroll view reports where it is.
        var shownAgain: () -> Void = {}
        /// Moved by the keys (Page Down, the arrows), VoiceOver or a selection dragged past the edge.
        var movedByOthers: () -> Void = {}
        /// End or ⌘↓: back to the newest message, as the button does. Short of them after a jump far
        /// up, the end of what's built isn't theirs.
        var toNewest: () -> Void = {}
        /// `false` for a chat kept out of sight, which isn't drawn, takes no clicks and VoiceOver
        /// passes over. AppKit hides it: hidden by SwiftUI, with a view's opacity or its place in
        /// a stack, both chats' scroll views were put into the window again on every switch.
        private(set) var shown = true {
            didSet {
                guard shown != oldValue else { return }
                if shown { shownAgain() }
                isHidden = !shown
                // A scroll still coasting as its chat goes out of sight would hold the window's
                // cursors until it stopped.
                if !shown {
                    wheel.end()
                    times.cancel()
                    endLiveScroll()
                }
                // The window may have been resized while it was out of sight (`tile`).
                if shown { settle() }
                report(always: shown)
                pointSoon()
            }
        }
        private var sight: ConversationSight?
        /// Which messages the pointer is over.
        let pointer = ConversationPointer()
        /// Which of their parts are in sight (`onInSight`).
        let inSight = ConversationInSight()
        private var pointerInside = false
        private var pointsSoon = false
        /// How far down the hosting view the messages reach at this width, as SwiftUI measured
        /// them; `nil` until it has.
        private var contentHeight: CGFloat?
        /// Where they start in it; `nil` until SwiftUI has said. A long way down, so earlier
        /// ones have room above (`WholePixelStack`).
        private var contentTop: CGFloat?
        var anchor: RowAnchor?
        private let document = TranscriptDocument()
        private let knob = TranscriptKnob()
        private var hosted: NSView?
        private(set) var insets = (top: CGFloat(0), bottom: CGFloat(0))
        private var reported: ConversationViewport?
        private var isLive = false
        /// Moves of the conversation's own under way, which aren't `movedByOthers`, and where it was.
        private var ownMoves = 0, lastTop: CGFloat?
        /// The clip's size and the document's frame as last settled: AppKit moves the clip as
        /// either changes, which isn't a move by others.
        private var settledShape: (clip: CGSize, document: CGRect) = (.zero, .zero)
        /// The header's fade, and where the bars over the conversation end, in the chat's pane.
        var fade: HeaderFade?, barsEnd: CGFloat = 0
        /// A mouse's wheel, which the conversation scrolls for itself.
        private lazy var wheel = TranscriptWheel(view: self)
        /// A trackpad's two-finger swipe to the left, which shows the times.
        private(set) lazy var times: TimeSwipe = {
            let times = TimeSwipe(view: self)
            #if DEBUG
                // `-demo-times`: every chat opens with its times shown, for screenshots.
                times.forced = ProcessInfo.processInfo.arguments.contains("-demo-times")
            #endif
            return times
        }()
        private var resignObserver: NSObjectProtocol?
        private var observers: [NSObjectProtocol] = []
        private var clickMonitor: Any?
        private weak var marker: JumpMarker.MarkerView?

        init() {
            super.init(frame: .zero)
            let clip = FlippedClipView()
            clip.drawsBackground = false
            clip.postsBoundsChangedNotifications = true
            contentView = clip
            drawsBackground = false
            automaticallyAdjustsContentInsets = false
            // The conversation draws its own knob (`ScrollKnob`).
            hasVerticalScroller = false
            hasHorizontalScroller = false
            horizontalScrollElasticity = .none
            documentView = document
            addSubview(knob)
            addTrackingArea(
                NSTrackingArea(
                    rect: .zero, options: [.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect],
                    owner: self))
            knob.scroll = { [weak self] in self?.scroll(toOffset: $0) }
            knob.dragging = { [weak self] in self?.scrollingByHand($0) }
            observe(NSView.boundsDidChangeNotification, of: clip) { $0.clipMoved() }
            observe(NSScrollView.willStartLiveScrollNotification, of: self) { $0.startLiveScroll() }
            observe(NSScrollView.didEndLiveScrollNotification, of: self) { $0.endLiveScroll() }
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        private func observe(
            _ name: Notification.Name, of object: AnyObject,
            _ action: @escaping @MainActor (TranscriptScrollView) -> Void
        ) {
            observers.append(
                NotificationCenter.default.addObserver(forName: name, object: object, queue: nil) { [weak self] _ in
                    MainActor.assumeIsolated { if let self { action(self) } }
                })
        }

        func hold(_ host: NSView) {
            hosted = host
            document.addSubview(host)
        }

        /// Shown while its chat is the one on screen, as the chat's sight says: straight from
        /// the sight, as a switch changes nothing SwiftUI would tell this view about.
        func follow(_ sight: ConversationSight?) {
            guard sight !== self.sight else { return }
            self.sight = sight
            sight?.heard = { [weak self] in self?.shown = $0 }
            shown = sight.isShown
        }

        /// The scroll view is going away.
        func close() {
            wheel.end()
            times.cancel()
            watchResign(nil)
            endLiveScroll()
            observers.forEach(NotificationCenter.default.removeObserver)
            observers = []
            watchClicks(false)
        }

        // MARK: Geometry

        func setInsets(top: CGFloat, bottom: CGFloat) {
            guard insets.top != top || insets.bottom != bottom else { return }
            own {
                // The same message stays under the header as the bars change.
                let offset = viewport.offset
                insets = (top, bottom)
                contentInsets = NSEdgeInsets(top: top, left: 0, bottom: bottom, right: 0)
                placeKnob()
                scroll(toOffset: offset)
                settle()
            }
        }

        private func own(_ move: () -> Void) {
            ownMoves += 1
            defer { ownMoves -= 1 }
            move()
        }

        /// The keys, VoiceOver or a selection dragged past the edge moved the clip: that move
        /// stands, so the opening's row is let go before `settle` would put it back.
        private func clipMoved() {
            let top = contentView.bounds.minY
            let resized = settledShape != (contentView.bounds.size, document.frame)
            if ownMoves == 0, !isLive, shown, !resized, let lastTop, abs(top - lastTop) >= 0.5 {
                anchor?.unpin()
                movedByOthers()
            }
            lastTop = top
            settle()
        }

        /// The scroll view was resized. The clip view says only when it moves, not when it's
        /// resized, so the messages take their new width from here. A chat kept out of sight
        /// takes it when it's next shown: the window would otherwise wrap every kept chat's
        /// messages again on each frame of a resize.
        override func tile() {
            own {
                super.tile()
                placeKnob()
                if shown { settle() }
            }
        }

        /// At the trailing edge of the part the bars leave in sight.
        private func placeKnob() {
            let height = max(bounds.height - insets.top - insets.bottom, 0)
            knob.frame = CGRect(
                x: bounds.maxX - TranscriptKnob.width - 1, y: isFlipped ? insets.top : insets.bottom,
                width: TranscriptKnob.width, height: height)
        }

        func measured(_ height: CGFloat) {
            guard height != contentHeight else { return }
            contentHeight = height
            settle()
        }

        /// The rows take up this part of the hosting view.
        func used(_ space: CGRect) {
            // The stack made room above by moving every row down: the conversation follows.
            let down = anchor?.takeShift() ?? 0
            guard space.minY != contentTop || down != 0 else { return }
            contentTop = space.minY
            settle()
            if down != 0 { own { scrollClip(to: onPixels(contentView.bounds.minY + down)) } }
        }

        /// The document is as wide as the scroll view and covers the part of the hosting view
        /// the messages take up, at the same coordinates: a point in one is that point in the
        /// other and in the scroll view's own content. Messages added above then change where
        /// the document starts and nothing else: no message moves, and nor does the scroll view.
        private func settle() {
            let top = onPixels(contentTop ?? 0)
            let bottom = max(onPixels(contentHeight ?? 0, .up), top)
            let frame = CGRect(x: 0, y: top, width: contentView.bounds.width, height: bottom - top)
            if document.frame != frame {
                // A wheel's turn counts from the content's top, which this may move.
                wheel.moved(by: document.frame.minY - top)
                wheel.built()
                own {
                    document.frame = frame
                    document.bounds = frame
                    hosted?.frame = CGRect(x: 0, y: 0, width: frame.width, height: bottom)
                }
                // What AppKit counts as drawn doesn't grow with the document: it would ask
                // for the new part (`prepareContent`) only as a scroll reached the old edge,
                // and its scrolling thread stands still until the main thread has answered.
                document.preparedContentRect = frame
            }
            settledShape = (contentView.bounds.size, document.frame)
            // The opening's row stays where it was put (`RowAnchor.pin`). Not in a chat kept out of
            // sight, which is laid out at the shown chat's height: it's put back as it's shown.
            let pinned =
                shown
                ? anchor?.pinned(
                    sight: contentView.bounds.minY + insets.top, height: viewport.height, margin: openingMargin,
                    end: document.frame.maxY) : nil
            if case .move(let sight) = pinned { own { scrollClip(to: onPixels(sight - insets.top)) } }
            anchor?.see(contentView.bounds.minY + insets.top, height: viewport.height)
            inSight.shown = contentView.bounds
            report(always: pinned == .lost)
            // The content can move under a pointer that's still, as when a reply comes in.
            if !isLive, pointerInside { pointSoon() }
        }

        var viewport: ConversationViewport {
            let clip = contentView.bounds
            return ConversationViewport(
                contentHeight: document.frame.height, height: clip.height - insets.top - insets.bottom,
                offset: clip.minY - document.frame.minY + insets.top)
        }

        /// Not before the messages are measured: an empty conversation looks like one at its top,
        /// which asks for earlier messages.
        func report(always: Bool = false) {
            guard contentHeight != nil, contentTop != nil else { return }
            let viewport = viewport
            knob.geometry = ScrollKnobGeometry(viewport)
            guard always || viewport != reported else { return }
            reported = viewport
            changed(viewport)
        }

        /// A length on whole pixels. The messages' heights aren't, so nor is the conversation's end,
        /// and AppKit scrolls to wherever it's asked: between pixels, where SwiftUI's drawing
        /// (bubbles, pictures, labels) blurs and stays blurred through the scrolls by hand that
        /// follow, which move by whole pixels from there.
        private func onPixels(_ length: CGFloat, _ rule: FloatingPointRoundingRule = .toNearestOrAwayFromZero)
            -> CGFloat
        {
            let scale = window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1
            return (length * scale).rounded(rule) / scale
        }

        func scroll(toOffset offset: CGFloat) {
            let before = contentView.bounds.minY
            place(offset)
            wheel.moved(by: contentView.bounds.minY - before)
        }

        /// Moves to an offset from the content's top, on the nearest pixel. With `glide`, the
        /// scroll view is there at once and what's drawn follows (`show`); `key` names that
        /// showing, for a move made ahead of its time that may be taken back (`drop`).
        func place(_ offset: CGFloat, glide: Glide? = nil, key: String? = nil) {
            let y = onPixels(document.frame.minY + offset - insets.top)
            guard abs(contentView.bounds.minY - y) > 0.01 else { return }
            let from = contentView.bounds.minY
            // Before the move: AppKit asks what's in sight as the scroll view moves.
            if let glide { trails.append(Trail(distance: from - y, ends: glide.end, key: key)) }
            own { scrollClip(to: y) }
            if let glide { show(from: from, glide, key: key) }
        }

        private func scrollClip(to y: CGFloat) {
            contentView.scroll(to: NSPoint(x: 0, y: y))
            reflectScrolledClipView(contentView)
        }

        /// Takes back the showing of moves that haven't begun to show. Whoever asks puts the
        /// scroll view back where it was before them.
        func drop(_ keys: [String]) {
            keys.forEach { contentView.layer?.removeAnimation(forKey: $0) }
            trails.removeAll { $0.key.map(keys.contains) ?? false }
        }

        /// A move still being shown: what's drawn is up to `distance` from the scroll view until
        /// it `ends`.
        private struct Trail {
            let distance: CGFloat
            let ends: CFTimeInterval
            let key: String?
        }

        private var trails: [Trail] = []
        /// How far past the scroll view each way the screen may get before the main thread
        /// next has a say: AppKit goes on with a trackpad's scroll while it's busy.
        private static let overrun: CGFloat = 800

        /// The part of the conversation the screen may show, in the clip view's coordinates:
        /// where the scroll view is, back to where what's drawn still is behind a wheel's
        /// turn (`show`), and some way past both. AppKit draws a view's words only where it
        /// counts them as visible (`SelectableTextView.visibleRect`).
        var shownRect: NSRect {
            if !trails.isEmpty {
                let now = CACurrentMediaTime()
                trails.removeAll { $0.ends < now }
            }
            var above = Self.overrun
            var below = Self.overrun
            for trail in trails {
                if trail.distance > 0 { below += trail.distance } else { above -= trail.distance }
            }
            let clip = contentView.bounds
            return NSRect(x: clip.minX, y: clip.minY - above, width: clip.width, height: clip.height + above + below)
        }

        /// `false` for a chat kept out of sight.
        var isShown: Bool { shown }

        /// The room an opening leaves above its row (`ConversationOpening.margin`), with the header
        /// and the bars over the conversation as they are now.
        var openingMargin: CGFloat { ConversationOpening.margin(fadeEnd: fade?.end, barsEnd: barsEnd) }

        func carryOn() { wheel.carryOn() }

        /// Draws the move just made a part at each display refresh, from where the conversation
        /// was. The window server shows each part at its refresh, however late in one the main
        /// thread's work landed, and several moves can be under way: each adds what's left of
        /// its own. Every part is on whole pixels: between them SwiftUI's drawing blurs.
        private func show(from: CGFloat, _ glide: Glide, key: String?) {
            guard let layer = contentView.layer else { return }
            let distance = from - contentView.bounds.minY
            let left = glide.left
            let move = CAKeyframeAnimation(keyPath: "bounds.origin")
            move.isAdditive = true
            move.calculationMode = .discrete
            move.values = left.map { NSValue(point: NSPoint(x: 0, y: onPixels(distance * $0))) }
            // The first value stays for `wait` refreshes, each of the others for one.
            let refreshes = glide.refreshes
            move.keyTimes = ([0] + (0..<left.count).map { glide.wait + $0 }).map {
                NSNumber(value: Double($0) / Double(refreshes))
            }
            move.duration = Double(refreshes) * glide.refresh
            move.beginTime = layer.convertTime(glide.start, from: nil)
            // Until it begins, none of the move shows: one made ahead waits its refresh out.
            move.fillMode = .backwards
            layer.add(move, forKey: key)
        }

        func show(item: Int) -> Bool {
            guard let marker, marker.item == item, marker.window != nil else { return false }
            let viewport = viewport
            let frame = marker.convert(marker.bounds, to: document)
            scroll(toOffset: min(max(frame.midY - document.frame.minY - viewport.height / 2, 0), viewport.end))
            return true
        }

        /// Told a moment later: the marker hears of its own size before SwiftUI has placed what
        /// it sits in.
        func mark(_ marker: JumpMarker.MarkerView) {
            self.marker = marker
            DispatchQueue.main.async { [weak self] in self?.marked() }
        }

        // MARK: Scrolling by hand

        /// End and ⌘↓ mean the newest message. From the scroll view itself, or passed up from the
        /// messages (`doCommand`, a message's text).
        override func scrollToEndOfDocument(_ sender: Any?) {
            toNewest()
        }

        override func moveToEndOfDocument(_ sender: Any?) {
            scrollToEndOfDocument(sender)
        }

        override func keyDown(with event: NSEvent) {
            if Self.goesToEnd(event) {
                scrollToEndOfDocument(nil)
            } else {
                super.keyDown(with: event)
            }
        }

        /// End, or ⌘↓.
        nonisolated static func goesToEnd(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .shift, .option, .control])
            return (event.keyCode == 119 && modifiers.isEmpty) || (event.keyCode == 125 && modifiers == .command)
        }

        /// A wheel's events come here first; a trackpad's are AppKit's (`TranscriptWheel`), once
        /// it's clear they aren't a swipe for the times (`TimeSwipe`).
        override func scrollWheel(with event: NSEvent) {
            if times.take(event, passOn: { super.scrollWheel(with: $0) }) { return }
            if !wheel.routed(event) { super.scrollWheel(with: event) }
        }

        /// AppKit scrolls from the main thread a scroll view that takes scrolls itself, unless
        /// it says this: a trackpad's scrolls go straight on to AppKit here.
        override class var isCompatibleWithResponsiveScrolling: Bool { true }

        func startLiveScroll() {
            guard !isLive else { return }
            isLive = true
            pointer.holds = true
            // On every frame of a scroll the window otherwise asks every view under the pointer,
            // through all of SwiftUI's, which cursor to show: a fifth of a core.
            window?.disableCursorRects()
            scrollingByHand(true)
        }

        func endLiveScroll() {
            guard isLive else { return }
            isLive = false
            window?.enableCursorRects()
            scrollingByHand(false)
            pointSoon()
        }

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            if newWindow !== window {
                wheel.end()
                times.cancel()
                endLiveScroll()
            }
            super.viewWillMove(toWindow: newWindow)
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            watchClicks(window != nil)
            watchResign(window)
            if window != nil { TitleBarDoubleClick.watch() }
        }

        /// A display with pixels of another size.
        override func viewDidChangeBackingProperties() {
            super.viewDidChangeBackingProperties()
            let offset = viewport.offset
            settle()
            scroll(toOffset: offset)
        }

        // MARK: Pointer

        override func mouseEntered(with event: NSEvent) {
            pointerInside = true
            point()
        }

        override func mouseMoved(with event: NSEvent) { point() }

        override func mouseExited(with event: NSEvent) {
            pointerInside = false
            point()
        }

        /// Tells the messages where the pointer is: nowhere over the bars the conversation
        /// scrolls under. Not during a scroll, when each message passing under it would show its
        /// bar (`ConversationPointer.holds`).
        private func point() {
            guard !isLive else { return }
            pointer.holds = false
            guard pointerInside, shown, let window else {
                pointer.location = nil
                return
            }
            let place = convert(window.mouseLocationOutsideOfEventStream, from: nil)
            let top = isFlipped ? insets.top : insets.bottom
            let inSight = CGRect(
                x: bounds.minX, y: bounds.minY + top, width: bounds.width,
                height: bounds.height - insets.top - insets.bottom)
            pointer.location = inSight.contains(place) ? document.convert(place, from: self) : nil
        }

        /// The same once this pass is over: SwiftUI's views can't change while it lays them out,
        /// which is when it says the content's height and whether the chat is shown.
        private func pointSoon() {
            guard !pointsSoon else { return }
            pointsSoon = true
            DispatchQueue.main.async { [weak self] in
                self?.pointsSoon = false
                self?.point()
            }
        }

        /// A window that stops being key may not hear a swipe's end: its times go.
        private func watchResign(_ window: NSWindow?) {
            if let resignObserver { NotificationCenter.default.removeObserver(resignObserver) }
            resignObserver = window.map {
                NotificationCenter.default.addObserver(
                    forName: NSWindow.didResignKeyNotification, object: $0, queue: nil
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.times.cancel() }
                }
            }
        }

        // MARK: Clicks

        /// A chat kept out of sight is still laid out here, under the one shown.
        override func hitTest(_ point: NSPoint) -> NSView? { shown ? super.hitTest(point) : nil }

        override func accessibilityChildren() -> [Any]? { shown ? super.accessibilityChildren() : [] }

        /// The messages take their own clicks, in a hosting view of their own, so the window's
        /// SwiftUI views never hear of one. Seen as it's sent: only a click the conversation is
        /// about to get, not one on a bar drawn over it.
        private func watchClicks(_ watching: Bool) {
            if let clickMonitor { NSEvent.removeMonitor(clickMonitor) }
            clickMonitor = nil
            guard watching else { return }
            clickMonitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in
                MainActor.assumeIsolated { self?.saw(event) }
                return event
            }
        }

        private func saw(_ click: NSEvent) {
            guard shown, let window, click.window === window, let content = window.contentView,
                let container = content.superview
            else { return }
            let target = content.hitTest(container.convert(click.locationInWindow, from: nil))
            if target?.isDescendant(of: self) == true { clicked() }
        }
    }
#endif
