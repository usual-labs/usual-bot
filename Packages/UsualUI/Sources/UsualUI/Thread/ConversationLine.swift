import Foundation

/// Opening a chat at its NEW line (`ConversationScrollState.seekLine`): what an opening holds, and
/// for how long. Every hold has its exits, and `leave()` drops them all; from then on the chat
/// follows the usual rules from where it is.
struct LineSeek {
    /// Waits for the line and the viewport to be measured, to land once. Ends with the landing,
    /// or with `leave()`.
    var seeking = false
    /// The line's top from the content's top, in the load shown; `nil` while it isn't drawn there.
    /// Set before each change (`ConversationScroll`).
    var top: CGFloat?
    /// Where the landing put the chat and, until the move shows, where it was before. The chat
    /// rests at the line only while the scroll view is at one of them; any other move lets go.
    /// A move that doesn't show in time lets go too (`landingOverdue`).
    var landing: (to: CGFloat, from: CGFloat?)?
    /// A reply was being written as the chat opened: the end isn't followed until you go there.
    var holds = false
    /// The load this opening waits for, the gateway's copy after the saved one: it goes back to
    /// the line, once. `nil` when the chat was already attached as it opened.
    var reloadAt: Int?
    /// The wait follows that reload: it lands from reports made after the reload's layout.
    var afterReload = false
    /// The conversation's height as the opening was first measured. Much less room by the time
    /// the reload comes means the keyboard came up: you tapped the message box.
    var openingHeight: CGFloat?
    /// Others' messages after the line, by load (`added`).
    var lastNews: MessageCount?

    /// The room left above the NEW line, under the bars over the conversation.
    static let margin: CGFloat = 8
    /// Less room than this since the opening means the keyboard came up.
    static let keyboard: CGFloat = 150

    var rests: Bool { landing != nil }
    /// A move to the line was asked for and hasn't shown yet.
    var isLanding: Bool { seeking || landing?.from != nil }

    mutating func leave() {
        seeking = false
        landing = nil
        holds = false
        reloadAt = nil
        afterReload = false
        openingHeight = nil
    }

    /// The scroll view reported `viewport`. `above` is what earlier messages added above while
    /// the Mac's scroll view kept what's shown in place: the same spot, further from the top.
    /// `false`: something else moved the chat.
    mutating func stillRests(at viewport: ConversationViewport, above: CGFloat) -> Bool {
        if seeking || reloadAt != nil, openingHeight == nil { openingHeight = viewport.height }
        guard let landing else { return true }
        if abs(viewport.offset - landing.to) <= 1 {
            self.landing = (landing.to, nil)
        } else if above != 0, abs(viewport.offset - landing.to - above) <= 1 {
            self.landing = (landing.to + above, nil)
        } else if landing.from.map({ abs(viewport.offset - $0) > 1 }) ?? true {
            return false
        }
        return true
    }

    /// Earlier messages came in above, and the conversation moves to keep what's shown in place.
    mutating func movedForAbove(from offset: CGFloat, to target: CGFloat) {
        if landing != nil { landing = (target, offset) }
    }

    enum Landing: Equatable {
        /// All that's new fits with the end in view.
        case end
        /// The line just under the top bar, never past the end.
        case at(CGFloat)
    }

    /// Where to land in `viewport`, once.
    mutating func land(in viewport: ConversationViewport) -> Landing? {
        guard seeking, let top else { return nil }
        seeking = false
        afterReload = false
        let target = max(top - Self.margin, 0)
        if target >= viewport.end - 1, !holds { return .end }
        let offset = min(target, viewport.end)
        landing = (offset, abs(offset - viewport.offset) > 0.5 ? viewport.offset : nil)
        return .at(offset)
    }

    /// The reload this opening waits for came, with the line in it: wait again for where the line
    /// is laid out now, not where it was. Not if you did something first: the keyboard up, or what
    /// `untouched` says. Once: any later reload is as before.
    mutating func reloaded(_ load: Int, hasLine: Bool, untouched: Bool, height: CGFloat?) -> Bool {
        guard let reloadAt, load == reloadAt, hasLine, untouched else { return false }
        if let openingHeight, let height, height < openingHeight - Self.keyboard { return false }
        self.reloadAt = nil
        landing = nil
        top = nil
        seeking = true
        afterReload = true
        return true
    }

    /// The move to `offset` was asked for and still hasn't shown: let go.
    mutating func overdue(at offset: CGFloat) -> Bool {
        guard !seeking, let landing, landing.from != nil, abs(landing.to - offset) <= 1 else { return false }
        leave()
        return true
    }

    /// How many of others' messages after the line a reload added, while this opening holds the
    /// chat: they came while it couldn't hear them live. Within a load, `received` counts them.
    mutating func added(_ news: MessageCount?) -> Int {
        defer { lastNews = news }
        guard let news, let last = lastNews, news.load != last.load, news.count > last.count, seeking || rests
        else { return 0 }
        return news.count - last.count
    }
}

extension ConversationScrollState {
    /// Waits for the NEW line and the viewport to be measured, to land there.
    var seeksLine: Bool { line.seeking }
    /// The NEW line's top, from the content's top, in the load shown; `nil` while it isn't drawn.
    var lineTop: CGFloat? {
        get { line.top }
        set { line.top = newValue }
    }
    /// Opened at the NEW line and not moved since.
    var restsAtLine: Bool { line.rests }
    /// A move to the NEW line was asked for and hasn't shown yet.
    var isLandingAtLine: Bool { line.isLanding }
    /// The landing waits on a reload's layout: `ConversationScroll` lets the viewport report first.
    var landsAfterReload: Bool { line.afterReload }

    /// The NEW line went, or this copy went out of sight: the chat follows the usual rules from
    /// where it is.
    mutating func lineGone() { line.leave() }

    /// The row the NEW line is drawn above went, as a line over a tool step Simple view hides:
    /// nothing to land on. A reload the opening waits for may bring it.
    mutating func lineRowGone() {
        if line.reloadAt == nil { line.leave() }
    }
}
