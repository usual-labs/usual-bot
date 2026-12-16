import HermesKit
import SwiftUI

/// Open at the newest message, then follow it until the reader scrolls away; a button then offers
/// the way back. With a NEW line, open at the first new message, unless all that's new fits with
/// the end. A `jump` from search shows its message instead, highlighted for a moment.
struct ConversationScroll<Content: View>: View {
    var reload = 0
    var arrival: [Int] = []
    /// Your messages: one more brings the end back into view.
    var sent = MessageCount()
    /// Others' messages, counted on the way back while you read further up.
    var received = MessageCount()
    var jump: MessageJump? = nil
    /// Told the jump was taken, so it isn't taken again.
    var jumped: () -> Void = {}
    /// Adds earlier messages above as the reader nears the top; `false` when there are no more.
    var earlier: (Int) -> Bool = { _ in false }
    /// Whether there are earlier messages to add, asked before the work of adding them starts.
    var hasEarlier: () -> Bool = { false }
    /// Asked to open at the NEW line, by the view that knows this copy of the chat was just opened.
    var opening: LineOpening? = nil
    /// The NEW line. Its going lets go of it; on iPhone, a new one after the app was in the
    /// background is an opening too. A change of it alone never moves the chat.
    var newLine: NewLine? = nil
    /// The row the NEW line is drawn above (`NewMessagesLine`).
    var newLineRow: Int? = nil
    /// Others' messages after the NEW line, in which load (`ConversationScrollState.lineNews`).
    var lineNews: MessageCount? = nil
    /// A reply is being written.
    var running = false
    @ViewBuilder let content: Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var settledReload = 0
    /// Out of SwiftUI's sight, as the offset in it changes on every frame of a scroll; `chrome` is
    /// the part that's drawn.
    @State private var tracker = ScrollTracker()
    @State private var chrome = ConversationChrome()
    @State private var highlighted: Int?
    #if os(iOS)
        @State private var position = ScrollPosition()
        /// Kept back while a chat opening at its NEW line hasn't landed there, so its first frame
        /// isn't its end (`veil`).
        @State private var veiled = false
        /// A message's words, shown to select part of.
        @State private var selecting: SelectingText?
        @State private var reveal = TimeReveal()
        /// A fold you opened, to bring into sight.
        @State private var foldReveal = FoldReveal()
        @ScaledSize(relativeTo: .caption) private var revealWidth: CGFloat = 64
        @Environment(\.showConversationDetails) private var showDetails
    #else
        @Environment(\.conversationClicks) private var clicks
        @Environment(\.displayScale) private var displayScale
    #endif

    var body: some View {
        TakesOfferedSize {
            #if os(macOS)
                macScroll
            #else
                // `ScrollPosition.scrollTo(id:anchor:)` ignores the anchor on iOS 18 and leaves the
                // message at the top, under the bar; the reader centres it.
                ScrollViewReader { proxy in phoneScroll(proxy) }
            #endif
        }
    }

    /// The messages, in the column they're read in.
    private var messages: some View {
        GrowsOnly(release: chrome.releases, end: arrival) {
            // Lazy row-height estimates can leave a long transcript parked in blank space.
            // Measure the loaded messages together so the scroll bounds are real at every offset.
            rows
                .environment(\.highlightedItem, highlighted)
                #if os(macOS)
                    // The found message's highlight fades out. Said here: the messages have a
                    // hosting view of their own, which an animation started outside it doesn't reach.
                    .animation(highlighted == nil ? .easeOut(duration: 0.6) : nil, value: highlighted)
                #endif
                .animation(
                    reduceMotion || reload != settledReload ? nil : .spring(duration: 0.32, bounce: 0.12),
                    value: arrival
                )
                #if os(iOS)
                    .padding(.vertical, 16)
                #endif
                .zoomedFrame(maxWidth: Theme.columnWidth)
                .padding(.horizontal, ThreadPane.contentMargin)
                .frame(maxWidth: .infinity)
                .environment(\.newLineSpot, tracker.newLine)
                #if os(iOS)
                    .environment(reveal)
                    .modifier(RevealShift(reveal: reveal))
                #endif
        }
    }

    /// One under the next. On the Mac each takes whole pixels and stays where it is when
    /// earlier ones come in above (`WholePixelStack`), with the room above and below them part
    /// of the stack, which tells the scroll view how much of its space they take up.
    @ViewBuilder private var rows: some View {
        #if os(macOS)
            WholePixelStack(spacing: 12, scale: displayScale, padding: 16, anchor: tracker.link.anchor) {
                Color.clear
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(ConversationPointer.space))
                    } action: { [link = tracker.link] in
                        link.used($0)
                    }
                    .usedSpace()
                content
            }
        #else
            VStack(alignment: .leading, spacing: 12) { content }
        #endif
    }

    #if os(macOS)
        /// AppKit's scroll view (`TranscriptScroller`). It reaches under the bars pinned over the
        /// conversation, which are its insets: read here, where the conversation stops at them,
        /// as the way back does.
        private var macScroll: some View {
            following(
                GeometryReader { proxy in
                    TranscriptScroller(
                        link: tracker.link, insets: proxy.safeAreaInsets,
                        changed: { viewportChanged($0, reach: tracker.link.show(item:)) },
                        scrollingByHand: { byHand in
                            apply { $0.scrollingByHand(byHand) }
                            // A scroll that has paused is when the rest are built.
                            if scroll.nearsTop { addEarlier() }
                        },
                        marked: { if let pending = tracker.pendingJump { show(pending, tracker.link.show(item:)) } },
                        clicked: { clicks?.count += 1 }
                    ) {
                        messages
                    }
                    .handsOnEnvironment()
                    .ignoresSafeArea(.container, edges: .vertical)
                },
                reach: tracker.link.show(item:))
        }
    #else
        private func phoneScroll(_ proxy: ScrollViewProxy) -> some View {
            following(
                ScrollView {
                    messages
                        .coordinateSpace(.named(FoldReveal.space))
                        .environment(\.foldReveal, foldReveal)
                }
                .gesture(timesSwipe)
                .scrollPosition($position)
                .scrollDismissesKeyboard(.interactively)
                .defaultScrollAnchor(.bottom, for: .initialOffset)
                .opacity(veiled ? 0 : 1)
                // No size-change anchor: only this policy moves the viewport as the content changes.
                .onScrollGeometryChange(for: ConversationViewport.self) { geometry in
                    ConversationViewport(
                        contentHeight: geometry.contentSize.height, height: geometry.containerSize.height,
                        offset: geometry.contentOffset.y + geometry.contentInsets.top)
                } action: { _, viewport in
                    viewportChanged(viewport) { scrollTo($0, with: proxy) }
                }
                .onScrollPhaseChange { _, phase in
                    let byHand = phase == .tracking || phase == .interacting || phase == .decelerating
                    // A trackpad on the Mac reports `interacting` too, and a move mid-gesture holds there.
                    let touching = phase == .tracking || phase == .interacting
                    let lifted = scroll.isTouching && !touching
                    apply { $0.scrollingByHand(byHand, touching: touching, animating: phase == .animating) }
                    // Held at the top until the finger lifted, maybe with nothing scrolling to ask again.
                    // Only then: when coasting stops, the last geometry can be from before a move.
                    if lifted, scroll.nearsTop { addEarlier() }
                },
                reach: { scrollTo($0, with: proxy) }
            )
            .onChange(of: foldReveal.frame) { _, frame in
                guard let frame else { return }
                foldReveal.frame = nil
                show(fold: frame)
            }
            .environment(\.selectText) { selecting = SelectingText(text: $0, quote: $1) }
            .sheet(item: $selecting) { SelectTextSheet(text: $0.text, quote: $0.quote) }
        }

        /// Pulled left, the conversation shows when each message was sent; flicked left, it opens
        /// the Bot's page or the room's details, as in Grok's app.
        private var timesSwipe: SidewaysPan {
            SidewaysPan(direction: .left) { x in
                reveal.width = revealWidth
                reveal.offset = resisted(-x, limit: revealWidth)
            } ended: { x, velocity in
                if velocity < -700, x < -24 { showDetails?() }
                withAnimation(reduceMotion ? .easeOut(duration: 0.15) : .spring(duration: 0.3, bounce: 0.15)) {
                    reveal.offset = 0
                }
            }
        }
    #endif

    /// What the conversation does as it changes, whichever scroll view shows it. `reach` brings a
    /// message to the middle, and says `false` while it can't.
    private func following(_ scrollView: some View, reach: @escaping (Int) -> Bool) -> some View {
        scrollView
            .onChange(of: reload) {
                settledReload = reload
                tracker.newLine.load = reload
                apply {
                    $0.lineTop = lineTop(above: newLineRow)
                    return NewLineLog.note("reload \(reload)", &$0) {
                        $0.reload(reload, hasLine: newLineRow != nil, untouched: tracker.untouched())
                    }
                }
                if let pending = tracker.pendingJump { show(pending, reach) }
            }
            .onAppear {
                settledReload = reload
                tracker.newLine.load = reload
                tracker.newLineRow = newLineRow
                tracker.newLine.moved = { [tracker] in
                    // After a reload, the scroll view's report of the new layout may come after
                    // the line's: land once both are in.
                    guard tracker.state.landsAfterReload else { return lineMoved() }
                    Task { @MainActor in lineMoved() }
                }
                opening?.listen { seekLine($0) }
            }
            .onChange(of: newLineRow, initial: true) { old, row in
                tracker.newLineRow = row
                // Went, not never there: the first value can come after the opening asked.
                if row == nil, old != nil {
                    apply {
                        $0.lineRowGone()
                        return nil
                    }
                }
            }
            .onChange(of: running, initial: true) { tracker.running = running }
            .onChange(of: newLine, initial: true) { _, line in
                tracker.newLineValue = line
                if line == nil {
                    apply {
                        $0.lineGone()
                        return nil
                    }
                }
            }
            .onChange(of: lineNews, initial: true) {
                apply {
                    $0.lineNews(lineNews)
                    return nil
                }
            }
            .onDisappear {
                tracker.earlierSoon?.cancel()
                #if os(macOS)
                    tracker.addedSoon?.cancel()
                #endif
            }
            .onChange(of: jump, initial: true) { _, jump in
                guard let jump else { return }
                jumped()
                apply {
                    $0.leaveEnd(atReload: reload)
                    return nil
                }
                highlighted = jump.itemID
                // A message in history just loaded waits for that load's layout.
                if scroll.viewport == nil || reload != settledReload {
                    tracker.pendingJump = jump.itemID
                } else {
                    show(jump.itemID, reach)
                }
                Task {
                    try? await Task.sleep(for: .seconds(2.5))
                    if highlighted == jump.itemID { withAnimation(.easeOut(duration: 0.6)) { highlighted = nil } }
                }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { apply { $0.resume() } }
                #if os(iOS)
                    cameBack(phase)
                #endif
            }
            .onChange(of: arrival, initial: true) {
                apply {
                    $0.arrived(atReload: reload)
                    return nil
                }
            }
            .onChange(of: sent, initial: true) {
                apply { $0.sent(sent) }
            }
            .onChange(of: received, initial: true) {
                apply {
                    $0.received(received)
                    return nil
                }
            }
            // Over the scroll view, so it sits above the message box and stays put as you scroll.
            // Not for a conversation kept out of sight, which is under the one shown.
            .overlay(alignment: .bottom) {
                WhileShown {
                    ZStack {
                        if chrome.isAwayFromEnd, chrome.newMessagesBelow > 0 {
                            NewMessagesPill(count: chrome.newMessagesBelow) {
                                apply { $0.jumpToEnd() }
                            } dismiss: {
                                apply {
                                    $0.dismissNew()
                                    return nil
                                }
                            }
                            .transition(reduceMotion ? .opacity : .scale(scale: 0.8).combined(with: .opacity))
                        } else if chrome.isAwayFromEnd {
                            JumpToLatestButton(hasNew: chrome.hasNewBelow) { apply { $0.jumpToEnd() } }
                                .transition(reduceMotion ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
                        }
                    }
                    // As high as the messages end, clear of the message box's fade (`ComposerFloor`).
                    .padding(.bottom, 16)
                    // Out of sight, the chat holds nothing for its opening: back to it, it's as
                    // you left it, and nothing moves while it's hidden.
                    .onDisappear {
                        apply {
                            $0.lineGone()
                            return nil
                        }
                    }
                    .animation(.easeOut(duration: 0.18), value: chrome.isAwayFromEnd)
                    .animation(.easeOut(duration: 0.18), value: chrome.newMessagesBelow > 0)
                }
            }
    }

    private var scroll: ConversationScrollState { tracker.state }

    /// The scroll view moved or changed size.
    private func viewportChanged(_ viewport: ConversationViewport, reach: (Int) -> Bool) {
        apply {
            $0.lineTop = lineTop(above: tracker.newLineRow)
            guard $0.seeksLine || $0.restsAtLine else { return $0.update(viewport) }
            return NewLineLog.note("viewport", &$0) { $0.update(viewport) }
        }
        if scroll.nearsTop { addEarlier() }
        // The Mac's scroll view says it moved as it moves, so also from inside `show`.
        guard !tracker.isShowing else { return }
        if let pending = tracker.pendingJump {
            show(pending, reach)
        } else if let shown = tracker.jumpShown {
            tracker.jumpShown = nil
            if !scroll.isScrollingByHand { show(shown, reach, again: false) }
        }
    }

    /// Opens at the NEW line once it and the viewport are measured. On iPhone, a chat not yet drawn
    /// is kept back until it lands (`veil`), if the line is there to land on.
    private func seekLine(_ ask: LineOpening.Ask) {
        tracker.untouched = ask.untouched
        #if os(iOS)
            if scroll.viewport == nil, ask.hasLine { veil() }
        #endif
        apply {
            $0.lineTop = lineTop(above: tracker.newLineRow)
            return NewLineLog.note("seek", &$0) {
                $0.seekLine(running: ask.running, hasLine: ask.hasLine, reloadAt: ask.reloadAt)
            }
        }
    }

    /// The NEW line was laid out or moved.
    private func lineMoved() {
        apply {
            $0.lineTop = lineTop(above: tracker.newLineRow)
            return NewLineLog.note("line", &$0) { $0.lineMoved() }
        }
    }

    #if os(iOS)
        /// Back from the background, where you couldn't see the chat: a NEW line placed for what
        /// came meanwhile is an opening. Not from Control Center or a notification pulled down,
        /// which leave the app inactive, not in the background: the chat was in sight.
        private func cameBack(_ phase: ScenePhase) {
            if phase == .background {
                tracker.wasAway = true
                tracker.lineWhenAway = tracker.newLineValue
                // Out of sight: the opening holds nothing.
                apply {
                    $0.lineGone()
                    return nil
                }
            } else if phase == .active, tracker.wasAway {
                tracker.wasAway = false
                // The app places the line as it comes back, in this same update.
                Task { @MainActor in
                    guard let line = tracker.newLineValue, line != tracker.lineWhenAway,
                        LineOpening.opens(at: line, jump: jump)
                    else { return }
                    seekLine(LineOpening.Ask(running: tracker.running, hasLine: tracker.newLineRow != nil))
                }
            }
        }

        /// The chat's first frame waits for the move to the NEW line, so it isn't the end. It shows
        /// once the move shows (`apply`), and after 250 ms whatever happened.
        private func veil() {
            veiled = true
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(250))
                veiled = false
            }
        }
    #endif

    /// The move to the NEW line at `offset` gets a few frames to show, then is let go.
    private func landingDue(at offset: CGFloat) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(200))
            apply { state in NewLineLog.note("overdue", &state) { $0.landingOverdue(at: offset) } }
        }
    }

    /// The NEW line's top from the content's top, while it's drawn above `row`.
    private func lineTop(above row: Int?) -> CGFloat? {
        guard let top = tracker.newLine.top(above: row) else { return nil }
        #if os(macOS)
            return tracker.link.contentY(top)
        #else
            return top
        #endif
    }

    /// Changes the scroll state, redraws only when what's drawn changed, and makes the correction
    /// the change asks for.
    private func apply(_ change: (inout ConversationScrollState) -> CGFloat?) {
        let offset = change(&tracker.state)
        let motion = tracker.state.takeMotion()
        drawChrome()
        move(to: offset, motion)
        // The move to the NEW line, asked and not shown yet: if it hasn't shown soon, it won't.
        if let offset, tracker.state.isLandingAtLine, !tracker.state.seeksLine { landingDue(at: offset) }
        #if os(iOS)
            if veiled, !tracker.state.isLandingAtLine { veiled = false }
        #endif
    }

    private func drawChrome() {
        guard tracker.state.chrome != chrome else { return }
        #if os(macOS)
            // AppKit says its scroll view changed while SwiftUI is still updating, when SwiftUI's
            // state mustn't change: drawn once that's over.
            tracker.later(\.chromeQueued) {
                if tracker.state.chrome != chrome { chrome = tracker.state.chrome }
            }
        #else
            chrome = tracker.state.chrome
        #endif
    }

    /// Adds earlier messages. Those the screen doesn't need yet come a moment after the chat is
    /// drawn: building them first held every chat switch for as long again.
    private func addEarlier() {
        #if os(macOS)
            if scroll.earlierCanWait, !tracker.hasDrawn {
                guard tracker.earlierSoon == nil else { return }
                tracker.earlierSoon = Task {
                    try? await Task.sleep(for: .milliseconds(500))
                    guard !Task.isCancelled else { return }
                    tracker.earlierSoon = nil
                    tracker.hasDrawn = true
                    if scroll.nearsTop { addEarlier() }
                }
                return
            }
            // A few at a time and one lot a pass, so each is drawn before the next is built:
            // what a lot costs is time a scroll under way can't be drawn in. They're the
            // transcript's state, so they wait for the pass to end as `drawChrome` does.
            // Those wanted only to have more ready wait for a quiet moment (`spareWait`).
            tracker.later(\.earlierQueued) {
                guard tracker.link.isShown, scroll.nearsTop, hasEarlier() else { return }
                if scroll.earlierIsSpare {
                    guard tracker.earlierSoon == nil else { return }
                    if let wait = tracker.spareWait() {
                        tracker.earlierSoon = Task {
                            try? await Task.sleep(for: .seconds(wait))
                            guard !Task.isCancelled else { return }
                            tracker.earlierSoon = nil
                            if scroll.nearsTop { addEarlier() }
                        }
                        return
                    }
                }
                // Before the messages are built: a wheel being turned goes on through that.
                tracker.link.carryOn()
                tracker.built = ProcessInfo.processInfo.systemUptime
                guard earlier(scroll.earlierLot) else { return }
                // The next lot is asked for as these come in, which is after whatever turned up
                // while they were built: a wheel's events, a click, the display's next refresh.
                // Asked for now, it would go ahead of all of those.
                tracker.state.addingAbove(keepsPlace: true)
                tracker.addedSoon?.cancel()
                tracker.addedSoon = Task {
                    // Rows that show nothing (tool lines, when those are hidden) change no
                    // height, so nothing says they came in.
                    try? await Task.sleep(for: .milliseconds(100))
                    guard !Task.isCancelled else { return }
                    if tracker.state.addedAbove(), scroll.nearsTop { addEarlier() }
                }
            }
        #else
            guard scroll.earlierCanWait else {
                tracker.earlierSoon?.cancel()
                tracker.earlierSoon = nil
                if earlier(TranscriptWindow.page) { tracker.state.addingAbove() }
                return
            }
            guard tracker.earlierSoon == nil else { return }
            tracker.earlierSoon = Task {
                try? await Task.sleep(for: .milliseconds(500))
                guard !Task.isCancelled else { return }
                tracker.earlierSoon = nil
                if scroll.nearsTop, earlier(TranscriptWindow.page) { tracker.state.addingAbove() }
            }
        #endif
    }

    /// Brings a message to the middle, now or once it's laid out, and `again` after the next
    /// layout: a move to the end that the same update queued (history arriving with the jump)
    /// lands after this one and would win.
    private func show(_ itemID: Int, _ reach: (Int) -> Bool, again: Bool = true) {
        tracker.isShowing = true
        defer { tracker.isShowing = false }
        guard reach(itemID) else {
            tracker.pendingJump = itemID
            return
        }
        guard again else { return }
        tracker.pendingJump = nil
        tracker.jumpShown = itemID
    }

    #if os(iOS)
        /// Scrolls up just enough to show a fold you opened under the message box and its bars,
        /// keeping its line in sight when what it opened is taller than the screen. Following the
        /// newest message, the chat already moves for it.
        private func show(fold frame: CGRect) {
            guard let viewport = scroll.viewport, !scroll.followsEnd, !scroll.isScrollingByHand else { return }
            let margin: CGFloat = 12
            let hidden = frame.maxY + margin - (viewport.offset + viewport.height)
            guard hidden > 0 else { return }
            let target = min(viewport.offset + hidden, frame.minY - margin, viewport.end)
            guard target > viewport.offset + 1 else { return }
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.25)) { position.scrollTo(y: target) }
        }

        private func scrollTo(_ itemID: Int, with proxy: ScrollViewProxy) -> Bool {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { proxy.scrollTo(itemID, anchor: .center) }
            return true
        }
    #endif

    /// Longer than the longest glide (`Motion.animation`), with a few frames to spare.
    private static var glideOverdue: Duration { .milliseconds(450) }

    private func move(to offset: CGFloat?, _ motion: ConversationScrollState.Motion = .jump) {
        guard let offset else { return }
        #if os(macOS)
            tracker.link.scroll(to: offset)
        #else
            if let glide = motion.animation(reduceMotion: reduceMotion) {
                // Over the frames the keyboard or the new message takes, not in the first one.
                // The scroll view's return to `.idle` ends it (`scrollingByHand`); this transaction's
                // completion comes as the scroll view starts, or says it didn't draw it.
                withAnimation(glide) {
                    position.scrollTo(y: offset)
                } completion: { [tracker] in
                    tracker.state.glideCompleted(at: offset)
                }
                // In case the scroll view never animates it.
                Task { @MainActor [tracker] in
                    try? await Task.sleep(for: Self.glideOverdue)
                    tracker.state.glideOverdue(at: offset)
                }
                return
            }
            tracker.state.glideEnded(at: offset)
            // Correcting layout must not become another scroll animation or inherit a row transition.
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { position.scrollTo(y: offset) }
        #endif
    }
}

extension ConversationScrollState.Motion {
    /// How the iPhone makes the move; `nil` lands it in one frame. The keyboard took about 300 ms
    /// to come up on an iPhone 16 Pro (December 2026), and 0.25 s is meant to keep with it, which
    /// is unverified: in the iOS 27 Simulator the conversation still moved in one frame. Reduce
    /// Motion keeps the keyboard's glide, as the keys move anyway, and lets an arrival land at once.
    func animation(reduceMotion: Bool) -> Animation? {
        switch self {
        case .jump: nil
        case .resize: .smooth(duration: 0.25)
        case .arrival: reduceMotion ? nil : .smooth(duration: 0.3)
        }
    }
}

/// A conversation never gets shorter at its end: what leaves it, such as a card you answered,
/// leaves its space behind, and what arrives next fills that space first. Following the newest
/// message, the chat then only ever moves up. Only a change at the end (`end`, the conversation's
/// `arrival`) starts keeping space: something shrinking above it, as an image loads or the
/// transcript reloads shorter while a chat opens, would otherwise open the chat over a blank. The
/// space goes when `release` changes, which happens while it's out of sight, and when the width
/// changes. It's at most `limit` tall: removing more than that, as an undo can, is something you
/// did, and the chat may move for it.
struct GrowsOnly: Layout {
    var release: Int
    var end: [Int]
    static let limit: CGFloat = 320

    struct Cache {
        var width: CGFloat?
        var release: Int?
        var end: [Int]?
        var floor: CGFloat = 0
        /// The content's own height in the last measure, to tell whether space is being kept.
        var natural: CGFloat = 0
        var keeping = false
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }
    // The default makes a new cache, which would forget the floor whenever a message arrives.
    func updateCache(_ cache: inout Cache, subviews: Subviews) {}

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let size = child.sizeThatFits(proposal)
        cache.natural = size.height
        guard proposal.width != nil, proposal.width == cache.width, cache.release == release,
            cache.keeping || cache.end != end
        else { return size }
        return CGSize(width: size.width, height: max(size.height, min(cache.floor, size.height + Self.limit)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        guard let child = subviews.first else { return }
        child.place(at: bounds.origin, proposal: proposal)
        cache.keeping = cache.width == bounds.width && cache.release == release && bounds.height > cache.natural + 0.5
        cache.width = bounds.width
        cache.release = release
        cache.end = end
        cache.floor = bounds.height
    }
}

/// Fills the space it's offered without measuring the conversation. A scroll view asked its size
/// measures every message inside it, and the bars pinned over a chat (`safeAreaBar`) and the
/// window's minimum size ask on every update: that was about a fifth of switching chats.
struct TakesOfferedSize: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let width = proposal.width, let height = proposal.height else {
            return subviews.first?.sizeThatFits(proposal) ?? .zero  // an ideal size: only the content knows
        }
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }

    /// None. Left to the default, a stack around it (the kept chats' `ZStack`) asking for its
    /// alignment placed the scroll view, which measured every message in it: each chat kept out of
    /// sight made opening another one slower.
    func explicitAlignment(
        of guide: HorizontalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
        cache: inout ()
    ) -> CGFloat? { nil }

    func explicitAlignment(
        of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
        cache: inout ()
    ) -> CGFloat? { nil }
}

/// Back to the newest message with a count of what others sent while you read further up, as in
/// Grok's app. The × leaves you where you are and puts the plain way back in its place.
private struct NewMessagesPill: View {
    let count: Int
    let action: () -> Void
    let dismiss: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Button(action: action) {
                HStack(spacing: 4) {
                    Image(systemName: "arrow.down")
                        .zoomedFont(size: 11, weight: .semibold)
                    Text("^[\(count) new message](inflect: true)")
                        .zoomedFont(size: 12, weight: .medium)
                }
                .padding(.leading, 10)
                .padding(.trailing, 4)
                .zoomedFrame(height: 26)
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .tip("Jump to latest message", hint: false)
            .accessibilityLabel(Text("Jump to latest message"))
            .accessibilityValue(Text("^[\(count) new message](inflect: true)"))
            Button(action: dismiss) {
                Image(systemName: "xmark")
                    .zoomedFont(size: 9, weight: .bold)
                    .opacity(0.8)
                    .padding(.leading, 2)
                    .padding(.trailing, 9)
                    .zoomedFrame(height: 26)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .tip("Dismiss", hint: false)
            .accessibilityLabel(Text("Dismiss new messages"))
        }
        .foregroundStyle(.white)
        .background(Theme.newPill, in: Capsule())
        .shadow(color: .black.opacity(0.15), radius: 6, y: 2)
        #if os(macOS)
            .handOverText()
        #endif
        .accessibilityElement(children: .contain)
    }
}

/// Back to the newest message, shown while you're reading further up. A dot says more came in.
/// iPhone: a glass circle. Mac: a thin arrow on a solid circle, as in Grok's app; glass drew it
/// there as a small pale disc that got lost in the text under it.
private struct JumpToLatestButton: View {
    let hasNew: Bool
    let action: () -> Void
    @Environment(\.chatContact) private var contact

    var body: some View {
        button
            .overlay(alignment: .bottomTrailing) {
                if hasNew {
                    Circle()
                        .fill(contact?.accent ?? Theme.primary)
                        .zoomedFrame(width: 11, height: 11)
                        .offset(x: 1, y: 1)
                        .allowsHitTesting(false)
                }
            }
            .help("Jump to latest message")
            .accessibilityLabel(Text("Jump to latest message"))
            .accessibilityValue(hasNew ? Text("New messages") : Text(""))
    }

    @ViewBuilder private var button: some View {
        #if os(iOS)
            Button("Jump to latest message", systemImage: "arrow.down", action: action)
                .labelStyle(.iconOnly)
                .zoomedFont(size: 15, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .buttonStyle(.clickable(.glass))
                .buttonBorderShape(.circle)
                .controlSize(.large)
        #else
            Button(action: action) {
                Image(systemName: "arrow.down")
                    .zoomedFont(size: 14, weight: .regular)
                    .foregroundStyle(Theme.ink)
                    .zoomedFrame(width: 32, height: 32)
                    .background(Theme.bubble, in: Circle())
                    .overlay(Circle().strokeBorder(Theme.border, lineWidth: 1))
                    .contentShape(Circle())
            }
            .buttonStyle(.clickable)
            .handOverText()
        #endif
    }
}
