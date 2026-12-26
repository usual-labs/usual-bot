import Foundation

/// All dimensions come from the same layout pass; offsets count from the content's top.
struct ConversationViewport: Equatable {
    var contentHeight: CGFloat
    var height: CGFloat
    var offset: CGFloat

    var end: CGFloat { max(contentHeight - height, 0) }
    var isNearEnd: Bool { offset >= end - 40 }
    /// Less than a quarter of a page below: too little for a way back to be worth covering the
    /// end of the conversation (a card's buttons) with.
    var isWithinReachOfEnd: Bool { offset >= end - height / 4 }
    var isUsable: Bool {
        height > 0 && height.isFinite && contentHeight >= 0 && contentHeight.isFinite && offset.isFinite
    }
}

/// What the conversation draws from its scroll state: the way back, its dot, and when the space
/// kept at the end may go. The offset changes on every frame of a scroll and this rarely does, so
/// the conversation's view reads only this; reading the whole state re-ran its body every frame.
struct ConversationChrome: Equatable {
    var isAwayFromEnd = false
    var hasNewBelow = false
    var newMessagesBelow = 0
    var releases = 0
}

/// Scroll intent is separate from geometry: changing a row's height isn't a user's scroll.
struct ConversationScrollState {
    /// How many screens of earlier messages are kept ready above what's shown.
    var reach: CGFloat = 1
    private(set) var followsEnd = true {
        didSet { if followsEnd { forgetNew() } }
    }
    private(set) var isScrollingByHand = false
    /// The scroll view is drawing an animated scroll it was asked for (`.animating`).
    private(set) var isAnimating = false
    /// A finger is on the screen. iPhone's drag puts back a move made under it, so earlier messages,
    /// which need one, wait for it to lift.
    private(set) var isTouching = false
    private(set) var viewport: ConversationViewport?
    /// Something arrived at the end while the reader was away from it.
    private(set) var hasNewBelow = false
    /// Messages from others that came in since the reader left the end, for the pill that counts them.
    private(set) var newMessagesBelow = 0
    /// Messages from others as last counted, and how many of them the reader had seen.
    private var lastReceived: MessageCount?
    private var receivedSeen = 0
    /// The transcript load a search jumped into, which mustn't send the reader to the end.
    private var jumpedLoad: Int?
    private var arrivalLoad: Int?
    /// Your messages as last counted, to tell one you sent from a reload.
    private var lastSent: MessageCount?
    /// Your messages kept to send later, as last counted.
    private var lastHeld: Int?
    /// The newest messages are built: `false` after a jump far up (`TranscriptWindow.go`), until
    /// scrolling down reaches them. The end of the content isn't the conversation's then, so it
    /// isn't followed, and the way back shows. Said before each change.
    var endIsBuilt = true
    /// The content's height when later messages were added below it, until they're measured.
    private var heightBeforeBelow: CGFloat?
    /// The content's height when earlier messages were added above it, until they're measured.
    private var heightBeforeAbove: CGFloat?
    /// After that first measure, rows above can still grow (a picture pile leaves its placeholder).
    /// The last content height, until the reader is followed to the end again.
    private var heightAfterAbove: CGFloat?
    /// The held row's top in the content, once it has said so. Later growth then follows that
    /// row, so a reply growing at the end does not move the view.
    private var earlierAnchorY: CGFloat?
    /// Growth of the held row's place that landed while a scroll was under way.
    private var pendingAnchorShift: CGFloat = 0
    /// The scroll view leaves what's shown where it is as they come in (the Mac's), so there's
    /// no move to make for them.
    private var aboveKeepsPlace = false
    /// The move that keeps the reader in place over those messages, from where and to where, until
    /// the scroll view reports it. Geometry before then still has the old offset, so it still looks
    /// near the top: another page added then was measured from there, and its move undid this one's.
    private var movingAbove: (from: CGFloat, to: CGFloat)?
    /// Counts the times the space a conversation keeps at its end may go (`GrowsOnly`).
    private(set) var releases = 0
    /// That space is out of sight: you've scrolled more than its most above the end.
    private var spaceHidden = false
    #if os(macOS)
        /// The most the kept space can reach: `GrowsOnly.limit`, or a leaving card's own height.
        var keptMost: CGFloat = GrowsOnly.limit
    #endif
    /// iPhone: when the space for the conversation changes (the bars over the message box grow or
    /// go, the keyboard comes up), what was at the bottom of the screen stays there, as in other
    /// messengers. Anchored at the top, a taller strip of bars covered the last lines. The Mac's
    /// window keeps what's at its top.
    var keepsBottomOnResize = ComposerBar.onPhone
    /// iPhone: a move the screen asks for glides (`Motion`) rather than landing in one frame. The
    /// keyboard took 300 ms to come up while the conversation jumped 367 pt before its first frame,
    /// and a reply landing shifted everything above it in one frame. The Mac's scroll view jumps.
    var glides = ComposerBar.onPhone
    /// How the move just asked for should be made; read once with `takeMotion()`.
    private var motion = Motion.jump
    /// Where a glide under way is going: the corrections asked for on the way there are its own.
    private var gliding: CGFloat?
    /// That glide's animation is over and the scroll view didn't draw it (`glideCompleted`).
    private var glideNotDrawn = false
    /// Something came at the end of this load (`arrived`), for the next growth to glide to.
    private var arrivalToGlide = false
    /// You sent a message: the growth it brings shows at once, as Send's own feedback.
    private var sentToShow = false
    /// Since you sent, until something arrives: the moves the keyboard going down asks for land at
    /// once, as before. Your message could land mid-way, and a glide asked again on each of the
    /// keyboard's frames left the scroll view where it was, the newest line behind the box for a
    /// second, or went back up (iOS 27 Simulator, December 2026).
    private var afterSend = false
    /// iPhone: the box's next change of height is made in one frame (✕ ends a take at once), and
    /// so is the conversation's move with it, as after Send. Gliding, the rows went on moving for
    /// 12 frames after the box had landed (iOS 27 Simulator, December 2026). Stop's and the keys'
    /// changes animate, and glide with them.
    private var resizesAtOnce = false
    mutating func boxResizesAtOnce() { resizesAtOnce = glides }

    /// Where the chat opens (`ConversationOpening`).
    var opening = ConversationOpening()

    /// How a move is made.
    enum Motion: Equatable {
        /// In one frame: a correction, a reload, your own message, a jump.
        case jump
        /// With the space for the conversation, which the keyboard or the bars over the box changed.
        case resize
        /// Something arrived at the end while you follow it.
        case arrival
    }

    /// Away from the newest message, so a button offers the way back.
    var isAwayFromEnd: Bool {
        guard !followsEnd, let viewport else { return false }
        return !endIsBuilt || !viewport.isWithinReachOfEnd
    }

    var chrome: ConversationChrome {
        ConversationChrome(
            isAwayFromEnd: isAwayFromEnd, hasNewBelow: hasNewBelow, newMessagesBelow: newMessagesBelow,
            releases: releases)
    }

    mutating func update(_ viewport: ConversationViewport) -> CGFloat? {
        guard viewport.isUsable else { return nil }
        let previous = self.viewport
        self.viewport = viewport
        #if os(macOS)
            if !followsEnd, !viewport.isNearEnd { leftTheEnd = true }
        #endif
        if let moving = movingAbove, abs(viewport.offset - moving.to) < abs(viewport.offset - moving.from) {
            movingAbove = nil
        }
        #if os(macOS)
            let most = keptMost
        #else
            let most = GrowsOnly.limit
        #endif
        let hidden = !followsEnd && viewport.offset + viewport.height < viewport.contentHeight - most
        if hidden, !spaceHidden { releases += 1 }
        spaceHidden = hidden
        let resizedAtOnce = resizesAtOnce && previous.map { viewport.height != $0.height } == true
        if resizedAtOnce { resizesAtOnce = false }
        let grew = previous.map { viewport.contentHeight > $0.contentHeight } ?? false
        let arrival = arrivalToGlide && grew && !sentToShow
        if arrival { afterSend = false }
        if let previous, viewport.contentHeight != previous.contentHeight {
            arrivalToGlide = false
            sentToShow = false
        }
        if let before = heightBeforeBelow, viewport.contentHeight != before { heightBeforeBelow = nil }
        if let target = gliding, abs(viewport.offset - target) <= 1 { gliding = nil }
        // A glide the scroll view didn't draw isn't coming: where it stopped is corrected as any
        // other move is, as before.
        if gliding != nil, glideNotDrawn, !isAnimating { gliding = nil }
        // Moved away from where the glide is going while the scroll view isn't drawing it: it
        // isn't going there. A chat reopened while it was gliding ended 330 pt short and was put
        // right only when the glide was overdue, in one frame (iOS 27 Simulator, December 2026).
        if let target = gliding, !isAnimating, let previous,
            abs(viewport.offset - target) > abs(previous.offset - target) + 1
        {
            gliding = nil
        }
        // In one frame, as on the Mac: a glide here, started as a chat that opened at its NEW line
        // took its room, ended at the top of the content (iOS 27 Simulator, December 2026). The
        // keyboard's jump was measured following the end.
        if keepsBottomOnResize, let previous {
            // The tray's height is taken from the bottom of the visible area. Further up, the
            // lines being read stay where they are: skip keeping the bottom line, and if the
            // scroll view already moved, put the reading offset back. The hold lasts until the
            // mark is overdue, so a later report of the same change can't keep the new bottom.
            if let hold = trayHoldOffset, !followsEnd, !isScrollingByHand, abs(viewport.offset - hold) > 1 {
                gliding = nil
                return hold
            }
            if !(waitsForOneStepRoom && !followsEnd), let offset = keepingBottom(from: previous, to: viewport) {
                gliding = nil
                return offset
            }
        }
        var cameAbove = false
        if let before = heightBeforeAbove, viewport.contentHeight != before {
            // A height that lands while the view is still moving keeps the wait: clearing it
            // here dropped the correction, and the new rows showed in place of the ones on screen.
            if isScrollingByHand, !followsEnd, !aboveKeepsPlace {
                return nil
            }
            heightBeforeAbove = nil
            cameAbove = true
            // A glide under way was going to an end these moved: what follows jumps.
            gliding = nil
            // At rest only: setting the position from code ends a fling. Rows above come in
            // only while nothing is moving (`ConversationScroll.fillEarlier` / the button), so
            // this correction never meets `.tracking`, `.interacting` or `.decelerating`.
            if !followsEnd, !aboveKeepsPlace, !isScrollingByHand {
                // Resting at the built edge, the rows on screen keep their place: the offset
                // moves by the growth, the same as a press. Pinning the top would push them down.
                let offset = viewport.offset + viewport.contentHeight - before
                movingAbove = (viewport.offset, offset)
                heightAfterAbove = viewport.contentHeight
                return offset
            }
        }
        // The first measure is not the last: rows above can still take their height. Until the
        // held row reports, keep the place by the growth itself (`earlierAnchorMoved` takes over).
        if heightBeforeAbove == nil, earlierAnchorY == nil, let before = heightAfterAbove,
            viewport.contentHeight != before, !followsEnd, !aboveKeepsPlace
        {
            if isScrollingByHand { return nil }
            let offset = viewport.offset + viewport.contentHeight - before
            heightAfterAbove = viewport.contentHeight
            movingAbove = (viewport.offset, offset)
            gliding = nil
            return offset
        }
        if heightAfterAbove != nil { heightAfterAbove = viewport.contentHeight }
        guard let offset = correction else { return nil }
        if followsEnd, let previous, !cameAbove, !afterSend {
            if viewport.height != previous.height {
                if resizedAtOnce { gliding = nil } else { return glide(to: offset, .resize) }
            }
            if arrival { return glide(to: offset, .arrival) }
            // A glide under way goes on to the new end, as when a reply lands while the keyboard
            // moves; on its way there, the frames it reports ask for nothing.
            if glides, gliding != nil { return glide(to: offset, .resize) }
        }
        gliding = nil
        return offset
    }

    /// `offset`, to be glided to on iPhone; `nil` when a glide is already going there.
    private mutating func glide(to offset: CGFloat, _ kind: Motion) -> CGFloat? {
        guard glides else { return offset }
        if let target = gliding, abs(target - offset) <= 1 { return nil }
        gliding = offset
        glideNotDrawn = false
        motion = kind
        return offset
    }

    /// How to make the move the last change asked for. Asked once per change: what isn't a glide
    /// jumps.
    mutating func takeMotion() -> Motion {
        defer { motion = .jump }
        return motion
    }

    /// The glide to `target` has run its animation's course (its completion), and the scroll view
    /// isn't drawing it: it took the move in one frame, or as far as it could go then. The next
    /// position it reports corrects what's left, as a move made in one frame is. In a room, two
    /// glides were asked for as the keyboard came up, before it moved; the scroll view went to the
    /// first, 18 pt short of the end it had no room for yet, and with the second taken as under
    /// way nothing asked again: the chat rested there (iOS 27 Simulator, December 2026). A glide
    /// it draws is `.animating` by then: the completion came 2–19 ms after it started.
    mutating func glideCompleted(at target: CGFloat) {
        guard let gliding, abs(gliding - target) <= 1, !isAnimating else { return }
        glideNotDrawn = true
    }

    /// The glide to `target` was never drawn (Reduce Motion).
    mutating func glideEnded(at target: CGFloat) {
        if let gliding, abs(gliding - target) <= 1 { self.gliding = nil }
    }

    /// The glide to `target` has had its time and the scroll view isn't drawing it: it never
    /// started (one it draws ends at `.idle`, in `scrollingByHand`). It's dropped, so it no longer
    /// holds back corrections, and what the scroll view did with the request stands, as with a move
    /// made in one frame. Landed here instead, one asked for as the keyboard came up in a short
    /// chat, before the scroll view had the keyboard's inset, moved the chat 22 pt half a second
    /// after the keys settled (iOS 27 Simulator, December 2026). The animation's own completion
    /// can't say when a glide is over: it came 2–19 ms after the scroll view started.
    @discardableResult mutating func glideOverdue(at target: CGFloat) -> Bool {
        guard let gliding, abs(gliding - target) <= 1, !isAnimating else { return false }
        self.gliding = nil
        return true
    }

    /// The call's tray takes its room in one step (`ConversationScroll`, iPhone). Its height is
    /// reported a report before the scroll view has its inset, so the glide asked for with the
    /// height can't move, and the inset landing changes nothing a viewport report holds: the
    /// newest 46 pt stayed under the tray for the whole call (07-known-issues). Only while this is
    /// set does the inset landing ask for anything; with it unset, nothing here runs. The same
    /// mark covers the tray going, so a reader further up isn't kept on the bottom line for that
    /// height change either (`keepingBottom`).
    private(set) var waitsForOneStepRoom = false
    private var oneStepRoom = 0
    /// Scrolled up, the offset the tray's height change must leave in place, until the mark is overdue.
    private var trayHoldOffset: CGFloat?

    /// The tray is about to take its room. Returns the mark `oneStepRoomOverdue` takes.
    mutating func roomComesInOneStep() -> Int {
        oneStepRoom += 1
        waitsForOneStepRoom = true
        if keepsBottomOnResize, !followsEnd { trayHoldOffset = viewport?.offset }
        return oneStepRoom
    }

    /// The inset never changed in time: the mark goes, so it can't stay set.
    mutating func oneStepRoomOverdue(_ mark: Int) {
        if mark == oneStepRoom {
            waitsForOneStepRoom = false
            trayHoldOffset = nil
        }
    }

    /// The scroll view's inset changed: the room it was waiting for, if it was. Following the end
    /// and short of it, the chat goes there in one frame. The glide asked for before can't be
    /// the test: the scroll view stays `.animating` after it. Further up, the mark stays until
    /// the tray's height change, which may still be coming: the inset can land first.
    mutating func oneStepRoomLanded() -> CGFloat? {
        guard waitsForOneStepRoom else { return nil }
        guard followsEnd else { return nil }
        waitsForOneStepRoom = false
        trayHoldOffset = nil
        guard !isScrollingByHand, let viewport, abs(viewport.offset - viewport.end) > 1 else { return nil }
        gliding = nil
        motion = .jump
        return viewport.end
    }

    /// Where to scroll so what was at the bottom of the screen stays there, when only the space
    /// for the conversation changed. Following the end, `correction` already shows the end.
    /// The call tray is left out: its height is taken from the bottom of the visible area, so
    /// keeping that line would push the lines being read, and leave them there when the tray goes.
    private func keepingBottom(from previous: ConversationViewport, to viewport: ConversationViewport) -> CGFloat? {
        guard !followsEnd, !isScrollingByHand, heightBeforeAbove == nil, movingAbove == nil, !opening.isAsking,
            !waitsForOneStepRoom, viewport.contentHeight == previous.contentHeight,
            viewport.height != previous.height
        else { return nil }
        let offset = min(max(previous.offset + previous.height - viewport.height, 0), viewport.end)
        return abs(offset - viewport.offset) > 1 ? offset : nil
    }

    /// Scrolling never asks for earlier rows: those come from the Load earlier messages button.
    var nearsTop: Bool { false }

    /// Rows above may be built only at rest. A finger down or a coasting scroll holds them;
    /// inserting then would move the content under the scroll, even with no offset correction.
    var mayAddEarlier: Bool { !isScrollingByHand }

    /// No background fill: at rest at the bottom a chat keeps its opening page. Rows above
    /// come only from Load earlier messages. Filling to 150 here built hundreds of rows and
    /// re-ran their bodies on every change (0.14.0).
    var mayFillEarlier: Bool { false }

    /// The fill of the opening window can wait while the newest rows follow the end.
    var fillCanWait: Bool {
        guard let viewport else { return false }
        return followsEnd && viewport.end > 0 && !isScrollingByHand
    }

    /// How much of the conversation is built below what's shown.
    private var below: CGFloat? {
        viewport.map { $0.contentHeight - $0.offset - $0.height }
    }

    /// The newest messages aren't built (`endIsBuilt`) and fewer than `reach` screens of later
    /// ones are ready below, so more should be built. They come in below what's shown, so
    /// nothing moves for them; a scroll under way gets them within a screen of the bottom, as
    /// earlier ones near the top.
    var nearsBottom: Bool {
        guard !endIsBuilt, let viewport, let below, heightBeforeBelow == nil, !isTouching else { return false }
        return below < viewport.height * (isScrollingByHand ? min(reach, 1) : reach)
    }

    /// Later messages are wanted only to have more ready: a screen of them is below already.
    var laterIsSpare: Bool {
        guard let viewport, let below else { return false }
        return below >= viewport.height
    }

    /// How many later messages to add at once: a page for a scroll under way, as earlier ones;
    /// otherwise a few, which are spare.
    var laterLot: Int {
        #if os(macOS)
            isScrollingByHand ? TranscriptWindow.page : TranscriptWindow.spare
        #else
            TranscriptWindow.page
        #endif
    }

    /// Later messages are being added below what's shown. No more are wanted until these are
    /// measured (`nearsBottom`).
    mutating func addingBelow() {
        heightBeforeBelow = viewport?.contentHeight
    }

    /// The messages being added below changed no height: stop waiting for them. `false` when
    /// they were measured already.
    mutating func addedBelow() -> Bool {
        defer { heightBeforeBelow = nil }
        return heightBeforeBelow != nil
    }

    /// Earlier messages are being added above what's shown. `keepsPlace` when the scroll view
    /// leaves what's shown where it is as they come in, so there's no move to make for them.
    mutating func addingAbove(keepsPlace: Bool = false) {
        heightBeforeAbove = viewport?.contentHeight
        aboveKeepsPlace = keepsPlace
        heightAfterAbove = nil
        earlierAnchorY = nil
        pendingAnchorShift = 0
    }

    /// iPhone: the row that was at the top of what's built, laid out at `y` in the content.
    /// A later change of that place is growth above it, and the offset follows.
    mutating func earlierAnchorMoved(to y: CGFloat) -> CGFloat? {
        let previous = earlierAnchorY
        earlierAnchorY = y
        guard heightBeforeAbove == nil, !followsEnd, !aboveKeepsPlace, let previous, let viewport
        else { return nil }
        let delta = y - previous
        guard abs(delta) > 0.5 else { return nil }
        if isScrollingByHand {
            pendingAnchorShift += delta
            return nil
        }
        let offset = viewport.offset + delta
        movingAbove = (viewport.offset, offset)
        gliding = nil
        return offset
    }

    /// The growth from those messages hasn't been measured yet.
    var waitingForAbove: Bool { heightBeforeAbove != nil }

    /// The wait can be dropped only while the height is still the one from before the lot.
    /// A height that already grew still needs its correction once the scroll rests.
    var aboveUnmeasured: Bool {
        guard let before = heightBeforeAbove, let viewport else { return heightBeforeAbove != nil }
        return viewport.contentHeight == before
    }

    /// The messages being added above changed no height, as rows that show nothing don't: stop
    /// waiting for them. `false` when they were measured already.
    mutating func addedAbove() -> Bool {
        defer {
            heightBeforeAbove = nil
            heightAfterAbove = nil
            earlierAnchorY = nil
            pendingAnchorShift = 0
        }
        return heightBeforeAbove != nil
    }

    /// The scroll view's phase changed: `scrolling` by hand, or `animating` a scroll it was asked for.
    mutating func scrollingByHand(_ scrolling: Bool, touching: Bool = false, animating: Bool = false) -> CGFloat? {
        let wasScrolling = isScrollingByHand
        let wasAnimating = isAnimating
        isAnimating = animating
        if animating { glideNotDrawn = false }
        // The glide puts the scroll view in `.animating` and reports no position until it's back
        // to `.idle`, so the last position is from before it and the correction would be the
        // glide's own target: asked for without animation, it drew the whole glide in one frame
        // (iOS 27 Simulator, December 2026). Its end is that return to `.idle`.
        if !scrolling, !wasScrolling, gliding != nil {
            guard wasAnimating, !animating else { return nil }
            gliding = nil
            return correction
        }
        isScrollingByHand = scrolling
        // A finger takes the conversation from a glide under way.
        if scrolling {
            gliding = nil
            afterSend = false
            opening.touched()
            trayHoldOffset = nil
        }
        isTouching = scrolling && touching
        // A move that hasn't landed by a gesture's end isn't coming.
        if !scrolling { movingAbove = nil }
        if scrolling {
            followsEnd = false
        } else if wasScrolling {
            // The end of what's built after a jump far up isn't the conversation's.
            followsEnd = endIsBuilt && viewport?.isNearEnd ?? true
            #if os(macOS)
                if followsEnd { cameBackToTheEnd() }
            #endif
            // A lot whose height landed while the scroll was moving: correct now, on rest,
            // rather than waiting for another geometry report that may not come.
            if let before = heightBeforeAbove, let viewport, viewport.contentHeight != before,
                !followsEnd, !aboveKeepsPlace
            {
                heightBeforeAbove = nil
                let offset = viewport.offset + viewport.contentHeight - before
                movingAbove = (viewport.offset, offset)
                heightAfterAbove = viewport.contentHeight
                gliding = nil
                return offset
            }
            if pendingAnchorShift != 0, let viewport, !followsEnd, !aboveKeepsPlace {
                let offset = viewport.offset + pendingAnchorShift
                pendingAnchorShift = 0
                movingAbove = (viewport.offset, offset)
                gliding = nil
                return offset
            }
            if earlierAnchorY == nil, let before = heightAfterAbove, let viewport,
                viewport.contentHeight != before, !followsEnd, !aboveKeepsPlace
            {
                let offset = viewport.offset + viewport.contentHeight - before
                heightAfterAbove = viewport.contentHeight
                movingAbove = (viewport.offset, offset)
                gliding = nil
                return offset
            }
        }
        return correction
    }

    /// The transcript was loaded again. `load` counts the loads.
    mutating func reload(_ load: Int) -> CGFloat? {
        releases += 1
        // The reload shows the newest page again, so a page being added is gone; with the same
        // newest messages no new height would ever say it arrived, and scrolling up would stop.
        heightBeforeAbove = nil
        heightAfterAbove = nil
        earlierAnchorY = nil
        pendingAnchorShift = 0
        heightBeforeBelow = nil
        movingAbove = nil
        gliding = nil
        arrivalToGlide = false
        afterSend = false
        guard load != jumpedLoad else { return nil }
        // The opening's own load places the chat itself (`ConversationOpening`); on iPhone, the
        // load that left a NEW line (`loadLeftLine`).
        if opening.reloaded(load) || opening.due == .lineLoad { return nil }
        followsEnd = true
        return correction
    }

    /// An opening placed the chat (`open(at:)`): from here on it scrolls as it always has.
    mutating func placeOpening(followsEnd: Bool) -> CGFloat? {
        self.followsEnd = followsEnd
        gliding = nil
        return correction
    }

    /// Search showed a message further up: stay there, as after scrolling away by hand. A message
    /// found in history the gateway just sent arrives with that load (`atReload`), in either order.
    mutating func leaveEnd(atReload load: Int) {
        opening.jumped()
        followsEnd = false
        gliding = nil
        jumpedLoad = load
    }

    /// A gesture's final phase can be lost when the app stops being active.
    mutating func resume() -> CGFloat? { scrollingByHand(false) }

    /// The conversation changed at its end. A change that came with a new load is history, not news,
    /// and neither is a `quietly` one, such as a call's line: followed to, never "New messages".
    mutating func arrived(atReload load: Int, quietly: Bool = false) {
        defer { arrivalLoad = load }
        guard load == arrivalLoad else { return }
        if followsEnd { arrivalToGlide = true } else if !quietly { hasNewBelow = true }
    }

    /// Counts the messages from others. Another load holds other messages, so it counts none as new.
    mutating func received(_ messages: MessageCount) {
        defer { lastReceived = messages }
        guard !followsEnd, lastReceived?.load == messages.load else {
            receivedSeen = messages.count
            return
        }
        newMessagesBelow = max(messages.count - receivedSeen, 0)
    }

    /// The pill's ×: what came stays below, but the reader doesn't want to be told about it.
    mutating func dismissNew() { forgetNew() }

    private mutating func forgetNew() {
        hasNewBelow = false
        newMessagesBelow = 0
        receivedSeen = lastReceived?.count ?? 0
    }

    #if os(macOS)
        /// The reader has been away from the end since they last came back to it.
        private var leftTheEnd = false
        /// Set when the reader comes back to the end, until the window takes it.
        private(set) var asksForKeptScreens = false

        /// Whether rows beyond the kept screens should go. Taken once.
        mutating func takeKeptScreensAsk() -> Bool {
            let asked = asksForKeptScreens
            asksForKeptScreens = false
            return asked
        }

        /// Coming back to the end after having left it: rows beyond the kept screens go, and
        /// every row on screen stays.
        private mutating func cameBackToTheEnd() {
            guard leftTheEnd else { return }
            leftTheEnd = false
            asksForKeptScreens = true
        }

        /// A kept chat hidden while it follows its end gives rows beyond the kept screens back.
        /// Left scrolled up, it keeps them.
        func givesRowsBackWhenHidden() -> Bool { followsEnd && !isScrollingByHand }

        /// Rows above the end may be dropped only while the reader follows it and isn't
        /// scrolling, and only once more than `reach + 2` screens are above the fold.
        func mayDropRowsAbove() -> Bool {
            guard followsEnd, !isScrollingByHand, endIsBuilt, let viewport else { return false }
            return viewport.end > viewport.height * RowsBack.drop(reach: reach)
        }

    #endif

    /// End, Jump to latest, or a send asked for the newest page, until `apply` takes it.
    private(set) var asksForNewestPage = false

    /// Whether that ask is still waiting. Taken once.
    mutating func takeNewestPageAsk() -> Bool {
        let asked = asksForNewestPage
        asksForNewestPage = false
        return asked
    }

    /// The jump-to-latest button: back to the newest message, and follow it again.
    mutating func jumpToEnd() -> CGFloat? {
        opening.touched()
        return showEnd()
    }

    /// You sent a message: show it and what comes back, wherever you'd scrolled to. Another load
    /// holds other messages, so it says nothing about sending.
    mutating func sent(_ messages: MessageCount) -> CGFloat? {
        defer { lastSent = messages }
        guard let lastSent, lastSent.load == messages.load else { return nil }
        // An undo took your message back: what went with it was your doing.
        if messages.count < lastSent.count { releases += 1 }
        guard messages.count > lastSent.count else { return nil }
        return showYours()
    }

    /// You sent a message the chat keeps to send later, as it isn't connected yet (its outbox):
    /// shown as one sent is. `count` counts those you sent, so what the outbox took back from
    /// before the app quit isn't one.
    mutating func held(_ count: Int) -> CGFloat? {
        defer { lastHeld = count }
        guard let lastHeld, count > lastHeld else { return nil }
        return showYours()
    }

    private mutating func showYours() -> CGFloat? {
        opening.touched()
        sentToShow = true
        afterSend = glides
        // A glide under way stops where it is: what follows lands at once.
        gliding = nil
        return showEnd()
    }

    /// You asked for the end, so it outranks a scroll by hand still under way: one that coasts,
    /// fingers resting on the trackpad, or one whose last phase never came. Left as scrolling, the
    /// chat would stay where it was and stop following.
    private mutating func showEnd() -> CGFloat? {
        let wasFollowing = followsEnd && !isScrollingByHand
        isScrollingByHand = false
        isTouching = false
        followsEnd = true
        asksForNewestPage = true
        #if os(macOS)
            cameBackToTheEnd()
        #endif
        // Already gliding to the end, as the jump-to-latest button is pressed while the keyboard
        // moves: it goes on there.
        if glides, wasFollowing, gliding != nil { return nil }
        gliding = nil
        return correction
    }

    private var correction: CGFloat? {
        guard let viewport, !isScrollingByHand else { return nil }
        if followsEnd, abs(viewport.offset - viewport.end) > 1 { return viewport.end }
        if viewport.offset > viewport.end + 1 { return viewport.end }
        if viewport.offset < -1 { return 0 }
        return nil
    }
}

/// How many of the conversation's messages are of a kind (yours, or others'), in which transcript load.
struct MessageCount: Equatable {
    var load = 0
    var count = 0
}
