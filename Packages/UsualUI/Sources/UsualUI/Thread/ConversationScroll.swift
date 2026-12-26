import HermesKit
import SwiftUI
import os

/// Open at the newest message, then follow it until the reader scrolls away; a button then offers
/// the way back. A `jump` from search shows its message instead, highlighted for a moment.
struct ConversationScroll<Content: View>: View {
    var reload = 0
    /// What's at the conversation's end (`GrowsOnly`), read again wherever it's needed.
    var arrival: () -> [Int] = { [] }
    /// Cards you can answer, and their last laid-out height: read where `GrowsOnly` is laid out.
    /// iPhone leaves the default: its `GrowsOnly` still keeps at most `limit`.
    var answeredCards: () -> (count: Int, height: CGFloat) = { (0, 0) }
    /// Rows that come at the end but aren't news, such as a call's line: followed to if you're at
    /// the end, never "New messages" if you're not.
    var quietArrival: () -> Int = { 0 }
    /// Your messages: one more brings the end back into view.
    var sent = MessageCount()
    /// Others' messages, counted on the way back while you read further up.
    var received = MessageCount()
    var jump: MessageJump? = nil
    /// Told the jump was taken, so it isn't taken again.
    var jumped: () -> Void = {}
    /// Builds the next fill lot of the opening window; `false` when the fill is done.
    /// Builds the next fill lot. `true` when the reader is resting at the built edge, so the
    /// rest of the window can come in one lot; otherwise the lot stays small.
    var fillEarlier: (Bool) -> Bool = { _ in false }
    /// Whether the opening window still has rows to fill in at rest.
    var needsFill: () -> Bool = { false }
    /// Whether the finished window still leaves older rows above it. A short chat does not.
    var leavesEarlier: () -> Bool = { false }
    /// Adds the next 150 shown rows from the button; `false` when there are no more.
    var loadEarlier: () -> Bool = { false }
    /// Whether there are earlier messages still in memory above the window.
    var hasEarlier: () -> Bool = { false }
    /// Adds later messages below as the reader nears the bottom of what's built, after a jump far
    /// up (`TranscriptWindow.go`); `false` when the newest are built.
    var later: (Int) -> Bool = { _ in false }
    /// Whether the newest messages aren't built, so there are later ones to add.
    var hasLater: () -> Bool = { false }
    /// Builds the newest page in place of what's shown, for the way back to it from a window
    /// short of them: building everything between would hold the chat for seconds.
    var latest: () -> Void = {}
    /// Mac: keeps the rows from this item down. Rows above it have left the kept screens.
    var trim: (Int) -> Void = { _ in }
    /// Where the chat opens, asked at each of the opening's moments (`ConversationOpening`);
    /// `nil` leaves it as it is.
    var opening: (ConversationOpening.Moment) -> ConversationOpening.Spot? = { _ in nil }
    /// Mac: loading the gateway's copy: the next load is the opening's own, if it comes before this
    /// ends.
    var loading = false
    /// Mac: your messages kept to send later, counted as you send them (`ConversationScrollState.held`).
    var held = 0
    /// iPhone: counts the loads that left the chat with a NEW line (`ChatThread.lineLoads`): each
    /// opens it there again, unless you've moved it.
    var lineLoads = 0
    @ViewBuilder let content: Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    #if os(iOS)
        @Environment(\.callTrayShown) private var callTrayShown
        @Environment(\.boxLanding) private var boxLanding
    #endif
    @State private var settledReload = 0
    /// Out of SwiftUI's sight, as the offset in it changes on every frame of a scroll; `chrome` is
    /// the part that's drawn.
    @State private var tracker = ScrollTracker()
    @State private var chrome = ConversationChrome()
    /// The Load earlier messages control is showing Loading, at the same size as the button.
    @State private var loadingEarlier = false
    /// A press arrived while the scroll was coasting: load once it rests.
    @State private var pendingLoad = false
    @State private var highlighted: Int?
    /// Pulled or swiped left, the conversation shows when each message was sent.
    @State private var reveal = TimeReveal()
    #if os(iOS)
        @State private var position = ScrollPosition()
        /// A message's words, shown to select part of.
        @State private var selecting: SelectingText?
        /// A fold you opened, to bring into sight.
        @State private var foldReveal = FoldReveal()
        /// Whether this chat is the one on screen, as the Mac's `tracker.link.isShown` says.
        @Environment(\.conversationSight) private var sight
        @ScaledSize(relativeTo: .caption) private var revealWidth: CGFloat = 64
        @Environment(\.showConversationDetails) private var showDetails
    #else
        @Environment(\.conversationClicks) private var clicks
        @Environment(\.displayScale) private var displayScale
        @Environment(\.headerFade) private var fade
        @Environment(\.rowsBackClock) private var rowsBackClock
        /// How far a swipe slides your bubbles: the iPhone's reach, with the window's zoom.
        @Zoomed private var revealWidth: CGFloat = 64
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
        GrowsOnlyAtEnd(
            release: chrome.releases, end: { arrival() + [quietArrival()] }, answeredCards: answeredCards,
            keptMost: growsOnlyKeptMost
        ) {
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
                    value: arrival() + [quietArrival()]
                )
                #if os(iOS)
                    .padding(.vertical, 16)
                #endif
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity)
                .environment(reveal)
                #if os(iOS)
                    .modifier(RevealShift(reveal: reveal))
                #endif
        }
    }

    /// One under the next. On the Mac each takes whole pixels and stays where it is when
    /// earlier ones come in above (`WholePixelStack`), with the room above and below them part
    /// of the stack, which tells the scroll view how much of its space they take up.
    @ViewBuilder private var rows: some View {
        #if os(macOS)
            WholePixelStack(spacing: 12, scale: displayScale, padding: 16, anchor: tracker.link.anchor, hold: hold) {
                Color.clear
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(ConversationPointer.space))
                    } action: { [link = tracker.link] in
                        link.used($0)
                    }
                    .usedSpace()
                earlierControl
                content
            }
            .environment(\.zoomStage, tracker.link.zoomStage)
        #else
            VStack(alignment: .leading, spacing: 12) {
                earlierControl
                content
            }
        #endif
    }

    #if os(macOS)
        /// The opening's own load, in the update that brings it: the row its first layout puts at
        /// the top (`RowAnchor.Hold`), or none, which sends it to the end as any load.
        private var hold: RowAnchor.Hold? {
            guard scroll.opening.awaited == reload else { return nil }
            return RowAnchor.Hold(load: reload, row: opening(.load)?.row, margin: tracker.link.openingMargin)
        }
    #endif

    #if os(macOS)
        /// AppKit's scroll view (`TranscriptScroller`). It reaches under the bars pinned over the
        /// conversation, which are its insets: read here, where the conversation stops at them,
        /// as the way back does.
        private var macScroll: some View {
            following(
                GeometryReader { proxy in
                    TranscriptScroller(
                        link: tracker.link, reveal: reveal, revealWidth: revealWidth, insets: proxy.safeAreaInsets,
                        fade: fade, barsEnd: proxy.frame(in: .named(HeaderGlass.space)).minY,
                        changed: { viewportChanged($0, reach: tracker.link.show(item:)) },
                        scrollingByHand: { byHand in
                            apply { $0.scrollingByHand(byHand) }
                            if byHand {
                                tracker.lastMove = ProcessInfo.processInfo.systemUptime
                                armIdleFill()
                            } else {
                                tracker.idleSoon?.cancel()
                                tracker.idleSoon = nil
                                fillOpening()
                            }
                            if takePendingLoad() { performLoad() }
                            if scroll.nearsBottom { addLater() }
                        },
                        marked: { if let pending = tracker.pendingJump { show(pending, tracker.link.show(item:)) } },
                        clicked: { clicks?.count += 1 },
                        shownAgain: {
                            tracker.state.opening.shownAgain()
                            fillOpening()
                        },
                        hiddenOutOfSight: {
                            #if os(macOS)
                                giveRowsBackIfHidden()
                            #endif
                        },
                        movedByOthers: { tracker.state.opening.touched() },
                        toNewest: { apply { $0.jumpToEnd() } }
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
                        .environment(\.newLineReport, NewLineReport(generation: lineLoads) { lineLaidOut(at: $0) })
                }
                .gesture(timesSwipe)
                .scrollPosition($position)
                .scrollDismissesKeyboard(.interactively)
                .defaultScrollAnchor(.bottom, for: .initialOffset)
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
                    if byHand {
                        tracker.lastMove = ProcessInfo.processInfo.systemUptime
                        armIdleFill()
                    } else {
                        tracker.idleSoon?.cancel()
                        tracker.idleSoon = nil
                        fillOpening()
                    }
                    if takePendingLoad() { performLoad() }
                    if lifted, scroll.nearsBottom { addLater() }
                }
                // The call's tray: while its room comes or goes the inset is watched
                // (`roomComesInOneStep`), and a reader further up keeps the lines they're reading.
                .onScrollGeometryChange(for: CGFloat.self) {
                    $0.contentInsets.bottom
                } action: { _, _ in
                    guard tracker.state.waitsForOneStepRoom else { return }
                    apply { $0.oneStepRoomLanded() }
                }
                .onChange(of: callTrayShown) { _, _ in
                    noteCallTray()
                },
                reach: { scrollTo($0, with: proxy) }
            )
            .onAppear { tracker.lineLoads = lineLoads }
            .onChange(of: lineLoads) { takeLineLoad() }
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
                #if os(macOS)
                    // Rows are numbered afresh: a hold kept by number would be another message's.
                    tracker.link.zoomStage.letGoAll()
                #endif
                #if os(iOS)
                    // Before the reload, which would otherwise take the chat to the end.
                    takeLineLoad()
                #endif
                apply { $0.reload(reload) }
                if let pending = tracker.pendingJump { show(pending, reach) }
            }
            #if os(macOS)
                .onChange(of: loading) {
                    if !loading { tracker.state.opening.stoppedLoading(at: reload) }
                }
            #endif
            .onAppear {
                settledReload = reload
                fillOpening()
            }
            #if os(iOS)
                .onChange(of: sight.isShown) { _, shown in
                    if shown { fillOpening() }
                }
            #endif
            .onDisappear {
                tracker.earlierSoon?.cancel()
                tracker.idleSoon?.cancel()
                tracker.idleSoon = nil
                // Let go of, not only stopped: the tracker outlives the view, and a fill still
                // waiting would hold back every later one when the chat is shown again. The
                // cancelled task must not clear a fill started after that (`fillOpening`).
                tracker.earlierSoon = nil
                tracker.laterSoon?.cancel()
                tracker.laterSoon = nil
                _ = tracker.state.addedBelow()
                _ = tracker.state.addedAbove()
                #if os(macOS)
                    tracker.addedSoon?.cancel()
                    tracker.addedBelowSoon?.cancel()
                    tracker.addedBelowSoon = nil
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
                #if os(macOS)
                    tracker.jumpStarted = .now
                #endif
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
                if phase == .active {
                    apply { $0.resume() }
                    fillOpening()
                }
            }
            .onChange(of: arrival(), initial: true) {
                #if os(macOS)
                    springStarts()
                #endif
                apply {
                    $0.arrived(atReload: reload)
                    return nil
                }
            }
            .onChange(of: quietArrival()) {
                #if os(macOS)
                    springStarts()
                #endif
                apply {
                    $0.arrived(atReload: reload, quietly: true)
                    return nil
                }
            }
            .onChange(of: sent, initial: true) {
                apply { $0.sent(sent) }
            }
            #if os(macOS)
                .onChange(of: held, initial: true) {
                    apply { $0.held(held) }
                }
            #endif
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
                    .animation(.easeOut(duration: 0.18), value: chrome.isAwayFromEnd)
                    .animation(.easeOut(duration: 0.18), value: chrome.newMessagesBelow > 0)
                }
            }
    }

    private var scroll: ConversationScrollState { tracker.state }

    /// Mac: the release reach `GrowsOnly` writes. iPhone keeps `limit`.
    private var growsOnlyKeptMost: KeptMost? {
        #if os(macOS)
            tracker.keptMost
        #else
            nil
        #endif
    }

    /// The scroll view moved or changed size.
    private func viewportChanged(_ viewport: ConversationViewport, reach: (Int) -> Bool) {
        #if os(macOS)
            apply {
                $0.keptMost = tracker.keptMost.value
                let move = $0.update(viewport)
                return open(&$0) ?? move
            }
        #else
            // The tray's height can land before `onChange`: mark it on this report, so
            // `keepingBottom` doesn't take the height change for the keyboard's.
            noteCallTray()
            apply {
                if boxLanding?.atOnce == true {
                    boxLanding?.atOnce = false
                    $0.boxResizesAtOnce()
                }
                let move = $0.update(viewport)
                $0.heldLineReport()
                return $0.phoneOpening(spot: opening) ?? move
            }
            moveToLine()
        #endif
        noteScrollMotion(viewport)
        if !scroll.isScrollingByHand { fillOpening() }
        if scroll.nearsBottom { addLater() }
        // The Mac's scroll view says it moved as it moves, so also from inside `show`.
        guard !tracker.isShowing else { return }
        if let pending = tracker.pendingJump {
            show(pending, reach)
        } else if let shown = tracker.jumpShown {
            tracker.jumpShown = nil
            if !scroll.isScrollingByHand { show(shown, reach, again: false) }
        }
    }

    #if os(macOS)
        /// The opening's moment came with this report (`ConversationOpening`): where the chat goes.
        /// `nil` leaves it to the report.
        private func open(_ state: inout ConversationScrollState) -> CGFloat?? {
            state.openingReport(
                shown: tracker.link.isShown, anchor: tracker.link.anchor, scale: displayScale,
                margin: tracker.link.openingMargin, awaiting: loading ? reload + 1 : nil, spot: opening)
        }
    #endif

    /// Changes the scroll state, redraws only when what's drawn changed, and makes the correction
    /// the change asks for.
    private func apply(_ change: (inout ConversationScrollState) -> CGFloat?) {
        tracker.state.endIsBuilt = !hasLater()
        let offset = change(&tracker.state)
        // Back to the end (its button, or a message you sent) from a window short of the newest
        // messages: the newest page takes its place, and the chat goes to its end once it's
        // laid out, as after a reload.
        if tracker.state.followsEnd, !tracker.state.endIsBuilt { showLatest() }
        #if os(macOS)
            // Back at the end, or still there with more than the kept screens above: rows
            // beyond those screens go, and every row on screen stays.
            if tracker.state.takeKeptScreensAsk() {
                // Shown, the opening window stays: dropping it would meet the fill. Hidden, the
                // kept chat still gives rows back (`giveRowsBackIfHidden`).
            } else if tracker.state.mayDropRowsAbove() {
                askDrop(.above)
            }
        #endif
        #if os(macOS)
            tracker.state.unpinUnlessKept(tracker.link.anchor)
        #endif
        if let landing = tracker.state.opening.takeLanding() { Trace.event("scroll.landing", landing) }
        let motion = tracker.state.takeMotion()
        drawChrome()
        move(to: offset, motion)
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

    /// The button at the top of what's built, or Loading while a press is under way, or while
    /// the fill is unfinished and the reader is within a screen of the built edge. A chat whose
    /// true start is inside the window shows neither: nothing at the top reserves space that
    /// later collapses.
    @ViewBuilder private var earlierControl: some View {
        // A short chat's fill must not put a control at the top that later vanishes and shifts
        // the rows: only a window that will still leave older rows shows one while it fills.
        if loadingEarlier || (needsFill() ? leavesEarlier() : hasEarlier()) {
            LoadEarlierMessagesButton(
                loading: loadingEarlier || (needsFill() && leavesEarlier() && scroll.nearBuiltEdge)
            ) {
                pressLoad()
            }
        }
    }

    /// A press while coasting waits for rest; a tap on iPhone normally stops the fling anyway.
    private func pressLoad() {
        guard hasEarlier(), !loadingEarlier, !needsFill() else { return }
        if scroll.isScrollingByHand {
            pendingLoad = true
            return
        }
        performLoad()
    }

    private func takePendingLoad() -> Bool {
        guard pendingLoad, !scroll.isScrollingByHand else { return false }
        pendingLoad = false
        return hasEarlier()
    }

    /// Shows Loading, then the next 150. At rest, so the iPhone's offset correction is allowed.
    private func performLoad() {
        guard hasEarlier(), !scroll.isScrollingByHand else { return }
        loadingEarlier = true
        #if os(macOS)
            tracker.later(\.earlierQueued) {
                defer { loadingEarlier = false }
                guard tracker.link.isShown, !tracker.state.isScrollingByHand else { return }
                tracker.link.carryOn()
                guard !tracker.state.isScrollingByHand, loadEarlier() else { return }
                tracker.state.addingAbove(keepsPlace: true)
            }
        #else
            DispatchQueue.main.async {
                defer { loadingEarlier = false }
                guard sight.isShown, !tracker.state.isScrollingByHand else { return }
                tracker.state.addingAbove()
                guard !tracker.state.isScrollingByHand, loadEarlier() else {
                    _ = tracker.state.addedAbove()
                    return
                }
            }
        #endif
    }

    /// A hand scroll that stops reporting is treated as at rest after 150 ms, so a lost
    /// end-of-scroll cannot hold the fill.
    private func armIdleFill() {
        tracker.idleSoon?.cancel()
        tracker.idleSoon = Task {
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            tracker.idleSoon = nil
            guard tracker.state.isScrollingByHand else { return }
            let quiet = ProcessInfo.processInfo.systemUptime - tracker.lastMove
            guard quiet >= 0.15 else {
                armIdleFill()
                return
            }
            apply { $0.scrollingByHand(false) }
            fillOpening()
        }
    }

    /// A scroll report that moved the offset restarts the idle wait.
    private func noteScrollMotion(_ viewport: ConversationViewport) {
        let moved = tracker.lastOffset.map { abs($0 - viewport.offset) > 0.5 } ?? true
        tracker.lastOffset = viewport.offset
        if moved { tracker.lastMove = ProcessInfo.processInfo.systemUptime }
        if scroll.isScrollingByHand, moved { armIdleFill() }
    }

    /// Fills the opening window up to 150 shown rows, only while nothing is moving.
    private func fillOpening() {
        // The closure that builds a lot is `fillEarlier`; this drives it at rest.
        guard scroll.mayAddEarlier, needsFill() else { return }
        #if os(macOS)
            // Small lots start as soon as the chat is drawn: a 500 ms hold left the window
            // unfinished for longer than a switch, and one lot a frame stays short.
            tracker.hasDrawn = true
            tracker.later(\.earlierQueued) {
                guard tracker.link.isShown, tracker.state.mayAddEarlier, needsFill() else { return }
                // The opening fill is one small lot a frame, so the window is there in well
                // under a second. `spareWait` is for lots nobody is waiting on.
                tracker.link.carryOn()
                tracker.built = ProcessInfo.processInfo.systemUptime
                let atEdge = tracker.state.nearBuiltEdge && !tracker.state.followsEnd
                guard tracker.state.mayAddEarlier, fillEarlier(atEdge) else { return }
                tracker.state.addingAbove(keepsPlace: true)
                tracker.addedSoon?.cancel()
                tracker.addedSoon = Task {
                    // One lot a frame: the next lot waits for this one's layout, not 100 ms.
                    try? await Task.sleep(for: .milliseconds(16))
                    guard !Task.isCancelled else { return }
                    _ = tracker.state.addedAbove()
                    if needsFill(), tracker.state.mayAddEarlier {
                        fillOpening()
                    }
                }
            }
        #else
            guard tracker.earlierSoon == nil else { return }
            tracker.earlierSoon = Task {
                // A fling that starts as the chat opens holds the fill (`mayAddEarlier`); there
                // is no extra wait, so the rest of the window can land on the frame it rests.
                tracker.earlierSoon = nil
                guard sight.isShown, tracker.state.mayAddEarlier, needsFill()
                else { return }
                // Capture the height before the lot: a long fill can lay out before the next line.
                tracker.state.addingAbove()
                let atEdge = tracker.state.nearBuiltEdge && !tracker.state.followsEnd
                guard tracker.state.mayAddEarlier, fillEarlier(atEdge) else {
                    _ = tracker.state.addedAbove()
                    return
                }
                // Wait until the growth is measured. Clearing the wait before that dropped the
                // offset move, and the rows on screen were pushed off (iOS Simulator, December 2026).
                // A successful lot that has not laid out yet still needs that move, so the wait
                // stays until the height changes. Giving up clears the wait: a later growth, such
                // as a streaming reply, must not be taken for rows above.
                for _ in 0..<120 {
                    try? await Task.sleep(for: .milliseconds(16))
                    guard !Task.isCancelled else { return }
                    if !tracker.state.waitingForAbove { break }
                }
                if tracker.state.aboveUnmeasured { _ = tracker.state.addedAbove() }
                if needsFill(), tracker.state.mayAddEarlier, !tracker.state.waitingForAbove {
                    fillOpening()
                }
            }
        #endif
    }

    /// Builds the newest page in place of a window short of it, once the pass is over: it's the
    /// transcript's state, which mustn't change while SwiftUI updates.
    private func showLatest() {
        #if os(macOS)
            tracker.later(\.latestQueued) {
                // A jump that came meanwhile, with history it loaded, leaves the end again.
                guard tracker.state.followsEnd, hasLater() else { return }
                latest()
                tracker.state.endIsBuilt = true
            }
        #else
            DispatchQueue.main.async {
                // A jump that came meanwhile, with history it loaded, leaves the end again.
                guard tracker.state.followsEnd, hasLater() else { return }
                latest()
                tracker.state.endIsBuilt = true
            }
        #endif
    }

    #if os(macOS)
        /// A drop is due. It runs on the first update in which nothing else is changing the
        /// transcript, with animations off and the scroll view keeping the rows in sight where
        /// they are. Never inside this update: the window is the transcript's state.
        private func askDrop(_ ask: RowsBack.Ask) {
            if tracker.dropAsked != .toKeptScreens { tracker.dropAsked = ask }
            tracker.later(\.trimQueued) { runDrop() }
        }

        /// Runs the drop asked for, waits, or lets it go once it isn't due. The one thing it
        /// waits for is the rows' arrival spring (`messages`: a message, a card, a reply starting
        /// or ending): a drop in an update the spring is drawing moves the rows above with it,
        /// and they climbed over the NEW line on screen. SwiftUI says nothing as an `.animation`
        /// ends, so one wake at its end (`springEnds`). Everything else is its own update: a
        /// reply's text growing, a resize, a zoom. A scroll by hand isn't due
        /// (`mayDropRowsAbove`), and its end asks again through `apply`.
        private func runDrop() {
            guard let ask = tracker.dropAsked else { return }
            let state = tracker.state
            let shown = tracker.link.isShown
            let due =
                switch ask {
                case .toKeptScreens: state.followsEnd && !state.isScrollingByHand
                case .above: shown && state.mayDropRowsAbove()
                }
            guard due else { return letGoOfDrop() }
            // Out of sight nothing is drawn: a kept chat gives its rows back as it hides.
            if shown {
                let clock = rowsBackClock ?? .system
                let left = tracker.springStarted + RowsBack.spring - clock.now
                if left > 0 {
                    wakeAtSpringEnd(in: left, clock)
                    return
                }
            }
            letGoOfDrop()
            dropWithoutAnimation()
        }

        /// The arrival spring starts in this update (`messages`): a drop waits it out.
        private func springStarts() {
            tracker.springStarted = (rowsBackClock ?? .system).now
        }

        private func wakeAtSpringEnd(in seconds: TimeInterval, _ clock: RowsBackClock) {
            tracker.springEnds?.cancel()
            tracker.springEnds = Task { @MainActor in
                await clock.sleep(seconds)
                guard !Task.isCancelled else { return }
                tracker.springEnds = nil
                runDrop()
            }
        }

        /// Nothing is waiting, and nothing is scheduled.
        private func letGoOfDrop() {
            tracker.dropAsked = nil
            tracker.springEnds?.cancel()
            tracker.springEnds = nil
        }

        /// The window change and the scroll correction land together, with no animation.
        private func dropWithoutAnimation() {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { dropBeyondKeptScreens() }
        }

        /// The first row still within the kept screens above the fold, handed to the window.
        private func dropBeyondKeptScreens() {
            guard let viewport = tracker.state.viewport, viewport.height > 0 else { return }
            let screens = RowsBack.kept(reach: tracker.state.reach)
            guard
                let id = RowsBack.firstKept(
                    rows: tracker.link.anchor.placedRows(), fold: viewport.offset, screen: viewport.height,
                    screens: screens, holding: tracker.link.view?.rowHoldingSelection)
            else { return }
            trim(id)
        }

        /// A kept chat put out of sight while it follows its end: rows beyond the kept screens
        /// go while nobody can see it, so the first frame shown again is already complete.
        /// Left scrolled up, the window stays where it is.
        private func giveRowsBackIfHidden() {
            guard tracker.state.givesRowsBackWhenHidden() else { return }
            askDrop(.toKeptScreens)
        }
    #endif

    /// Adds later messages below a window short of the newest (`TranscriptWindow.go`): a lot at
    /// a time, each drawn before the next is built, and those wanted only to have more ready at
    /// a quiet moment. They come in below what's shown, so nothing moves for them.
    private func addLater() {
        #if os(macOS)
            tracker.later(\.laterQueued) {
                guard tracker.link.isShown, scroll.nearsBottom, hasLater() else { return }
                // Spare ones wait for a quiet moment; any waits a step after rows held at an
                // earlier zoom were let go, so one step doesn't lay out both (`ZoomStage.lotWait`).
                let spare = scroll.laterIsSpare ? tracker.spareWait().map { Duration.seconds($0) } : nil
                if scroll.laterIsSpare, tracker.laterSoon != nil { return }
                if let wait = [spare, tracker.link.zoomStage.lotWait()].compactMap(\.self).max() {
                    guard tracker.laterSoon == nil else { return }
                    tracker.laterSoon = Task {
                        try? await Task.sleep(for: wait)
                        guard !Task.isCancelled else { return }
                        tracker.laterSoon = nil
                        if scroll.nearsBottom { addLater() }
                    }
                    return
                }
                tracker.link.carryOn()
                tracker.built = ProcessInfo.processInfo.systemUptime
                guard later(scroll.laterLot) else { return }
                tracker.state.addingBelow()
                tracker.addedBelowSoon?.cancel()
                tracker.addedBelowSoon = Task {
                    // Rows that show nothing change no height, so nothing says they came in.
                    try? await Task.sleep(for: .milliseconds(100))
                    guard !Task.isCancelled else { return }
                    if tracker.state.addedBelow(), scroll.nearsBottom { addLater() }
                }
            }
        #else
            guard tracker.laterSoon == nil else { return }
            // After the pass, as `showLatest`; and again if the lot changed no height.
            tracker.laterSoon = Task {
                tracker.laterSoon = nil
                guard !Task.isCancelled, sight.isShown, scroll.nearsBottom, hasLater(), later(scroll.laterLot)
                else { return }
                tracker.state.addingBelow()
                try? await Task.sleep(for: .milliseconds(100))
                guard !Task.isCancelled else { return }
                if tracker.state.addedBelow(), scroll.nearsBottom { addLater() }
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
        #if os(macOS)
            if let started = tracker.jumpStarted {
                tracker.jumpStarted = nil
                let ms = Int((ContinuousClock.now - started) / .milliseconds(1))
                let rows = tracker.link.anchor.rows
                Self.log.info("transcript.jump ms=\(ms, privacy: .public) rows=\(rows, privacy: .public)")
            }
        #endif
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

        /// The tray came or went: mark its room, once, with the same way out as before.
        private func noteCallTray() {
            guard tracker.trayShown != callTrayShown else { return }
            tracker.trayShown = callTrayShown
            let mark = tracker.state.roomComesInOneStep()
            Task { @MainActor [tracker] in
                try? await Task.sleep(for: .milliseconds(500))
                tracker.state.oneStepRoomOverdue(mark)
            }
        }

        /// The NEW line was laid out: the opening may put it under the bar now (`phoneOpening`).
        private func lineLaidOut(at top: CGFloat) {
            apply { $0.newLineLaidOut(at: top, spot: opening) }
            moveToLine()
        }

        /// Puts the NEW line under the bar, without animation, once this pass is over, and again
        /// while it hasn't landed (`lineMove`), also when no report comes to say. Once a turn, and
        /// one timed retry at a time: only those count toward giving up.
        private func moveToLine(timed: Bool = false) {
            guard scroll.opening.isAsking else { return }
            if timed { tracker.lineMoveTimed = true }
            guard !tracker.lineMoveQueued else { return }
            tracker.lineMoveQueued = true
            DispatchQueue.main.async {
                tracker.lineMoveQueued = false
                let counts = tracker.lineMoveTimed
                tracker.lineMoveTimed = false
                apply { $0.lineMove(counts: counts) }
                guard !tracker.lineRetryQueued else { return }
                tracker.lineRetryQueued = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                    tracker.lineRetryQueued = false
                    moveToLine(timed: true)
                }
            }
        }

        /// A load left the chat with a NEW line, once per load, whichever of the two changes comes
        /// first (`loadLeftLine`).
        private func takeLineLoad() {
            guard let seen = tracker.lineLoads, seen != lineLoads else { return }
            tracker.lineLoads = lineLoads
            apply {
                $0.loadLeftLine()
                return nil
            }
        }

        private func scrollTo(_ itemID: Int, with proxy: ScrollViewProxy) -> Bool {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { proxy.scrollTo(itemID, anchor: .center) }
            return true
        }
    #endif

    /// How long a jump took to show its message, and how many rows were built then, in numbers
    /// only: so a Mac can say whether going to a message far up is slow again.
    private static var log: Logger { Logger(subsystem: "UsualBot", category: "transcript") }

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

/// `GrowsOnly`, reading its `end` where it's laid out. On the Mac the rows have a hosting view
/// of their own (`TranscriptScroller`), which redraws as soon as what it shows changes: an end
/// handed in by the view around it came an update after the rows had shrunk, and no space was kept.
struct GrowsOnlyAtEnd<Content: View>: View {
    var release: Int
    let end: () -> [Int]
    var answeredCards: () -> (count: Int, height: CGFloat) = { (0, 0) }
    var keptMost: KeptMost? = nil
    @ViewBuilder let content: Content

    var body: some View {
        #if os(macOS)
            let cards = answeredCards()
            GrowsOnly(
                release: release, end: end(), cards: cards.count, cardHeight: cards.height, keptMost: keptMost
            ) { content }
        #else
            GrowsOnly(release: release, end: end()) { content }
        #endif
    }
}

/// Last laid-out height of each card you can answer. Geometry writes it; `GrowsOnly` reads it
/// where it's laid out.
@MainActor
final class AnsweredCardHeights {
    private var heights: [String: CGFloat] = [:]

    func note(_ id: String, _ height: CGFloat) { heights[id] = height }

    func height(of ids: [String]) -> CGFloat {
        ids.reduce(0) { $0 + (heights[$1] ?? 0) }
    }
}

/// How far the kept space can reach above the end, for letting it go once it's out of sight.
final class KeptMost: @unchecked Sendable {
    var value: CGFloat = GrowsOnly.limit
}

/// A conversation never gets shorter at its end: what leaves it, such as a card you answered,
/// leaves its space behind, and what arrives next fills that space first. Following the newest
/// message, the chat then only ever moves up. Only a change at the end (`end`, the conversation's
/// `arrival`) starts keeping space: something shrinking above it, as an image loads or the
/// transcript reloads shorter while a chat opens, would otherwise open the chat over a blank. The
/// space goes when `release` changes, which happens while it's out of sight, and when the width
/// changes. It's at most `limit` tall: removing more than that, as an undo can, is something you
/// did, and the chat may move for it. On the Mac, a card you answered keeps up to its own height.
struct GrowsOnly: Layout {
    var release: Int
    var end: [Int]
    #if os(macOS)
        var cards = 0
        var cardHeight: CGFloat = 0
        var keptMost: KeptMost? = nil
    #endif
    static let limit: CGFloat = 320

    struct Cache {
        var width: CGFloat?
        var release: Int?
        var end: [Int]?
        var floor: CGFloat = 0
        /// The content's own height in the last measure, to tell whether space is being kept.
        var natural: CGFloat = 0
        var keeping = false
        #if os(macOS)
            var cards: Int?
            var cardHeight: CGFloat = 0
            /// The most this keeping may hold: `limit`, or a leaving card's own height.
            var allowance: CGFloat = GrowsOnly.limit
        #endif
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }
    // The default makes a new cache, which would forget the floor whenever a message arrives.
    func updateCache(_ cache: inout Cache, subviews: Subviews) {}

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let size = child.sizeThatFits(proposal)
        #if os(macOS)
            let previousNatural = cache.natural
        #endif
        cache.natural = size.height
        guard proposal.width != nil, proposal.width == cache.width, cache.release == release,
            cache.keeping || cache.end != end
        else { return size }
        let allowance: CGFloat
        #if os(macOS)
            if cache.end != end {
                if let previous = cache.cards, cards < previous {
                    let measured = max(0, cache.cardHeight - cardHeight)
                    let shrink = max(0, previousNatural - size.height)
                    cache.allowance = max(Self.limit, max(measured, shrink))
                } else if !cache.keeping {
                    cache.allowance = Self.limit
                }
                // Still keeping a card's space: the next arrival must not drop the allowance.
            }
            allowance = cache.allowance
        #else
            allowance = Self.limit
        #endif
        return CGSize(width: size.width, height: max(size.height, min(cache.floor, size.height + allowance)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        guard let child = subviews.first else { return }
        child.place(at: bounds.origin, proposal: proposal)
        cache.keeping = cache.width == bounds.width && cache.release == release && bounds.height > cache.natural + 0.5
        cache.width = bounds.width
        cache.release = release
        cache.end = end
        cache.floor = bounds.height
        #if os(macOS)
            cache.cards = cards
            cache.cardHeight = cardHeight
            keptMost?.value = cache.keeping ? max(Self.limit, cache.allowance) : Self.limit
        #endif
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
            .tip("Jump to Latest", hint: false)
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
                // Solid under the glass, as on the Mac: the text it floats over showed through.
                .background(Theme.bubble, in: Circle())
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

extension EnvironmentValues {
    /// The call's tray is in the message box (`ThreadPane`), for the conversation to make its room.
    @Entry var callTrayShown = false
}

#if os(iOS)
    /// The message box's next height lands in one frame (✕ ends a take), for the conversation to
    /// land with it (`ConversationScrollState.boxResizesAtOnce`). One per pane (`ChatBars`).
    @MainActor final class BoxLanding {
        var atOnce = false
    }

    extension EnvironmentValues {
        @Entry var boxLanding: BoxLanding?
    }
#endif
