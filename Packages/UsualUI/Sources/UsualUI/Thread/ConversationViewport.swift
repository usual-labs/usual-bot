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
    /// The content's height when earlier messages were added above it, until they're measured.
    private var heightBeforeAbove: CGFloat?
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
    /// The chat was opened with a NEW line and waits for it and the viewport to be measured, to
    /// show the first new message (`seekLine`).
    private(set) var seeksLine = false
    /// The NEW line's top, from the content's top, as last measured; `nil` while it isn't drawn.
    /// Set before each change.
    var lineTop: CGFloat?
    /// Where the chat landed at the NEW line. It rests there only while the scroll view is still
    /// where the landing put it (or still where it was before, until the move shows): any other
    /// move, whoever made it, lets the line go.
    private var landing: (to: CGFloat, from: CGFloat?)?
    /// A reply was being written as the chat opened at its NEW line: the end isn't followed until
    /// the reader goes there.
    private var holdsLine = false
    /// Others' messages after the NEW line, by load: what a reload adds there while the chat rests
    /// at the line is announced like a live arrival (`lineNews`).
    private var lastLineNews: MessageCount?
    private var reloadNews = 0
    /// The opening's first reload hasn't come: it goes back to the line. Later ones are as before.
    private var reloadsToLine = false
    /// The room left above the NEW line, under the bars over the conversation.
    static let lineMargin: CGFloat = 8

    /// Opened at the NEW line and not moved since.
    var restsAtLine: Bool { landing != nil }
    /// A move to the NEW line was asked for and hasn't shown yet (`ConversationScroll` keeps the
    /// iPhone's first frame back until it has).
    var isLandingAtLine: Bool { seeksLine || landing?.from != nil }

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
        return !viewport.isWithinReachOfEnd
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
        if let landing {
            // Earlier messages came in above and the Mac's scroll view kept what's shown in
            // place: the same spot, further from the top. Not a move.
            let above = heightBeforeAbove.map { viewport.contentHeight - $0 } ?? 0
            if abs(viewport.offset - landing.to) <= 1 {
                self.landing = (landing.to, nil)
            } else if above != 0, abs(viewport.offset - landing.to - above) <= 1 {
                self.landing = (landing.to + above, nil)
            } else if landing.from.map({ abs(viewport.offset - $0) > 1 }) ?? true {
                leaveLine()
            }
        }
        if let moving = movingAbove, abs(viewport.offset - moving.to) < abs(viewport.offset - moving.from) {
            movingAbove = nil
        }
        let hidden = !followsEnd && viewport.offset + viewport.height < viewport.contentHeight - GrowsOnly.limit
        if hidden, !spaceHidden { releases += 1 }
        spaceHidden = hidden
        let grew = previous.map { viewport.contentHeight > $0.contentHeight } ?? false
        let arrival = arrivalToGlide && grew && !sentToShow
        if arrival { afterSend = false }
        if let previous, viewport.contentHeight != previous.contentHeight {
            arrivalToGlide = false
            sentToShow = false
        }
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
        if keepsBottomOnResize, let previous, let offset = keepingBottom(from: previous, to: viewport) {
            gliding = nil
            return offset
        }
        var cameAbove = false
        if let before = heightBeforeAbove, viewport.contentHeight != before {
            heightBeforeAbove = nil
            cameAbove = true
            // A glide under way was going to an end these moved: what follows jumps.
            gliding = nil
            // Even mid-gesture: what grew is above the reader, so this keeps them where they were.
            if !followsEnd, !aboveKeepsPlace {
                let offset = viewport.offset + viewport.contentHeight - before
                movingAbove = (viewport.offset, offset)
                // The same spot, further from the top: the chat still rests at the NEW line.
                if landing != nil { landing = (offset, viewport.offset) }
                return offset
            }
        }
        if !cameAbove, seeksLine, lineTop != nil { return landAtLine() }
        guard let offset = correction else { return nil }
        if followsEnd, let previous, !cameAbove, !afterSend {
            if viewport.height != previous.height { return glide(to: offset, .resize) }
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

    /// Where to scroll so what was at the bottom of the screen stays there, when only the space
    /// for the conversation changed. Following the end, `correction` already shows the end.
    private func keepingBottom(from previous: ConversationViewport, to viewport: ConversationViewport) -> CGFloat? {
        guard !followsEnd, !isScrollingByHand, heightBeforeAbove == nil, movingAbove == nil,
            viewport.contentHeight == previous.contentHeight, viewport.height != previous.height
        else { return nil }
        let offset = min(max(previous.offset + previous.height - viewport.height, 0), viewport.end)
        return abs(offset - viewport.offset) > 1 ? offset : nil
    }

    /// How much of the conversation is built above what's shown.
    private var above: CGFloat? {
        viewport.map { followsEnd ? $0.end : $0.offset }
    }

    /// Fewer than `reach` screens of earlier messages are ready above, so more should be built.
    /// A scroll under way gets them only once it's within a screen of the top: building holds
    /// the main thread, which a mouse's wheel is scrolled from, so the rest wait for the scroll
    /// to pause.
    var nearsTop: Bool {
        guard let viewport, let above, heightBeforeAbove == nil, movingAbove == nil, !isTouching else { return false }
        return above < viewport.height * (isScrollingByHand ? min(reach, 1) : reach)
    }

    /// Earlier messages are wanted only to have more ready: a screen of them is above already,
    /// so they can be built whenever suits (`ScrollTracker.spareWait`).
    var earlierIsSpare: Bool {
        guard let viewport, let above else { return false }
        return above >= viewport.height
    }

    #if os(macOS)
        /// How many earlier messages to add at once. A scroll by hand takes a page: each lot holds
        /// it a moment, so fewer is better. A screen the messages don't fill yet takes as many as
        /// a chat opens with: a few at a time, each lot moved what was showing down again. The
        /// rest are spare and come a few at a time, so a scroll that starts meanwhile waits for
        /// no more than those.
        var earlierLot: Int {
            if isScrollingByHand { return TranscriptWindow.page }
            if let viewport, viewport.end <= 0 { return TranscriptWindow.first }
            return TranscriptWindow.spare
        }
    #endif

    /// Earlier messages are wanted but nothing on screen is missing: following the end over a full
    /// screen. Building them can wait, so opening a chat draws its newest page first.
    var earlierCanWait: Bool {
        guard let viewport else { return false }
        return (followsEnd || restsAtLine) && viewport.end > 0
    }

    /// Earlier messages are being added above what's shown. No more are wanted until these
    /// are measured (`nearsTop`). `keepsPlace` when the scroll view leaves what's shown where it
    /// is as they come in, so there's no move to make for them.
    mutating func addingAbove(keepsPlace: Bool = false) {
        heightBeforeAbove = viewport?.contentHeight
        aboveKeepsPlace = keepsPlace
    }

    /// The messages being added above changed no height, as rows that show nothing don't: stop
    /// waiting for them. `false` when they were measured already.
    mutating func addedAbove() -> Bool {
        defer { heightBeforeAbove = nil }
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
            leaveLine()
        }
        isTouching = scrolling && touching
        // A move that hasn't landed by a gesture's end isn't coming.
        if !scrolling { movingAbove = nil }
        if scrolling {
            followsEnd = false
        } else if wasScrolling {
            followsEnd = viewport?.isNearEnd ?? true
        }
        return correction
    }

    /// The transcript was loaded again. `load` counts the loads. `hasLine`: the NEW line is in it.
    mutating func reload(_ load: Int, hasLine: Bool = false) -> CGFloat? {
        releases += 1
        // The reload shows the newest page again, so a page being added is gone; with the same
        // newest messages no new height would ever say it arrived, and scrolling up would stop.
        heightBeforeAbove = nil
        movingAbove = nil
        gliding = nil
        arrivalToGlide = false
        afterSend = false
        guard load != jumpedLoad else { return nil }
        // Opened at the NEW line and not moved since: the opening's first reload goes back there
        // once it's laid out again, as on iPhone a chat shows its saved copy and then the
        // gateway's. Without the line, or a later reload, as before.
        if seeksLine || restsAtLine, hasLine, reloadsToLine {
            reloadsToLine = false
            landing = nil
            seeksLine = true
            return landAtLine()
        }
        leaveLine()
        followsEnd = true
        return correction
    }

    /// Search showed a message further up: stay there, as after scrolling away by hand. A message
    /// found in history the gateway just sent arrives with that load (`atReload`), in either order.
    mutating func leaveEnd(atReload load: Int) {
        followsEnd = false
        gliding = nil
        jumpedLoad = load
        leaveLine()
    }

    /// A gesture's final phase can be lost when the app stops being active.
    mutating func resume() -> CGFloat? { scrollingByHand(false) }

    /// The conversation changed at its end. A change that came with a new load is history, not news.
    mutating func arrived(atReload load: Int) {
        defer { arrivalLoad = load }
        guard load == arrivalLoad else { return }
        // What comes in while the chat is open is followed or counted as before; the NEW line
        // no longer holds the reader.
        leaveLine()
        if followsEnd { arrivalToGlide = true } else { hasNewBelow = true }
    }

    /// Counts the messages from others. Another load holds other messages, so it counts none as new.
    mutating func received(_ messages: MessageCount) {
        defer { lastReceived = messages }
        guard !followsEnd, lastReceived?.load == messages.load else {
            receivedSeen = messages.count
            return
        }
        newMessagesBelow = max(messages.count - receivedSeen, 0) + reloadNews
    }

    /// The pill's ×: what came stays below, but the reader doesn't want to be told about it.
    mutating func dismissNew() { forgetNew() }

    private mutating func forgetNew() {
        hasNewBelow = false
        newMessagesBelow = 0
        reloadNews = 0
        receivedSeen = lastReceived?.count ?? 0
    }

    /// The jump-to-latest button: back to the newest message, and follow it again.
    mutating func jumpToEnd() -> CGFloat? { showEnd() }

    /// You sent a message: show it and what comes back, wherever you'd scrolled to. Another load
    /// holds other messages, so it says nothing about sending.
    mutating func sent(_ messages: MessageCount) -> CGFloat? {
        defer { lastSent = messages }
        guard let lastSent, lastSent.load == messages.load else { return nil }
        // An undo took your message back: what went with it was your doing.
        if messages.count < lastSent.count { releases += 1 }
        guard messages.count > lastSent.count else { return nil }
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
        leaveLine()
        // Already gliding to the end, as the jump-to-latest button is pressed while the keyboard
        // moves: it goes on there.
        if glides, wasFollowing, gliding != nil { return nil }
        gliding = nil
        return correction
    }

    /// The chat was opened with a NEW line: the first new message shows at the top, unless all
    /// that's new fits on screen with the end, which then shows and is followed as before.
    /// `running`: a reply is being written, and the end isn't followed until the reader goes
    /// there. Lands once the line and the viewport are measured (`lineTop`, `update`), once.
    mutating func seekLine(running: Bool) -> CGFloat? {
        seeksLine = true
        landing = nil
        holdsLine = running
        reloadsToLine = true
        return landAtLine()
    }

    /// The NEW line was laid out or moved (`lineTop`).
    mutating func lineMoved() -> CGFloat? { landAtLine() }

    /// The NEW line went: the chat follows the usual rules from where it is.
    mutating func lineGone() { leaveLine() }

    /// Others' messages after the NEW line, in which load. Those a reload adds while the chat
    /// rests at the line came while it couldn't hear them live: counted like a live arrival.
    mutating func lineNews(_ news: MessageCount?) {
        defer { lastLineNews = news }
        guard let news, let last = lastLineNews, news.load != last.load, news.count > last.count,
            seeksLine || restsAtLine
        else { return }
        reloadNews += news.count - last.count
        newMessagesBelow += news.count - last.count
        hasNewBelow = true
    }

    /// Shows as much of what's new as fits, from its top, and never past the end.
    private mutating func landAtLine() -> CGFloat? {
        guard seeksLine, let lineTop, let viewport, !isScrollingByHand, heightBeforeAbove == nil, movingAbove == nil
        else { return nil }
        seeksLine = false
        gliding = nil
        let top = max(lineTop - Self.lineMargin, 0)
        // It all fits: the end, followed, and from here on as if the line had never been.
        if top >= viewport.end - 1, !holdsLine {
            leaveLine()
            followsEnd = true
            return correction
        }
        followsEnd = false
        let offset = min(top, viewport.end)
        let moves = abs(offset - viewport.offset) > 0.5
        landing = (offset, moves ? viewport.offset : nil)
        return moves ? offset : nil
    }

    /// The reader moved, jumped or sent, something else moved the chat, or the line went: the
    /// NEW line no longer decides where the chat is.
    private mutating func leaveLine() {
        seeksLine = false
        landing = nil
        holdsLine = false
        reloadsToLine = false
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
