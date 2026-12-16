import HermesKit
import SwiftUI

/// Where a conversation's NEW line is drawn, so the chat can open at the first new message
/// (`ConversationScrollState.seekLine`). The line says so as it's laid out. An object nobody
/// observes, and the same one for the conversation's life: a kept chat is drawn again only when
/// what it shows changes.
@MainActor final class NewLineSpot {
    /// The row the line is drawn above, the transcript load it was drawn in, and its top in `space`.
    private(set) var row: Int?
    private var lineLoad: Int?
    private(set) var top: CGFloat?
    /// The load shown. A line reported from another is from before a reload: where it was then
    /// isn't where it is now, so it doesn't count until the line reports again. It does, as it's
    /// drawn afresh for each load (`NewMessagesLine`).
    var load = 0
    /// Told when the line is laid out or moves.
    var moved: () -> Void = {}

    /// The conversation's content: on the Mac its hosting view, which the scroll view converts
    /// from; on iPhone the content itself.
    #if os(macOS)
        nonisolated static let space = ConversationPointer.space
    #else
        nonisolated static let space = FoldReveal.space
    #endif

    func laidOut(row: Int, load: Int, top: CGFloat) {
        guard row != self.row || load != lineLoad || top != self.top else { return }
        self.row = row
        lineLoad = load
        self.top = top
        moved()
    }

    /// The line above `row` in `load` went. A line drawn since, above another row or in another
    /// load, stays.
    func gone(row: Int, load: Int) {
        guard row == self.row, load == lineLoad else { return }
        self.row = nil
        lineLoad = nil
        top = nil
    }

    /// The line's top, if it's drawn above `row` in the load shown.
    func top(above row: Int?) -> CGFloat? {
        guard let row, row == self.row, lineLoad == load else { return nil }
        return top
    }
}

extension EnvironmentValues {
    /// Where the NEW line reports itself; `nil` outside a conversation.
    @Entry var newLineSpot: NewLineSpot? = nil
}

/// Asks a conversation to open at its NEW line. Only the view that knows this copy of the chat was
/// just opened asks (`TranscriptView.opened`, `RoomPane`): a copy kept out of sight, or one that
/// stayed on screen, never moves because the line changed.
@MainActor final class LineOpening {
    /// What the conversation needs to know to open at the line.
    struct Ask {
        /// A reply is being written.
        var running = false
        /// The line has a row to land on in the copy shown. A line over a step Simple view hides,
        /// as the last item, has none.
        var hasLine = true
        /// The load the opening waits for: the gateway's copy, when the chat opened on its saved
        /// one (`ChatThread.isCatchingUp`). It goes back to the line once, if nothing was touched.
        var reloadAt: Int?
        /// Nothing was typed in the message box since the opening.
        var untouched: @MainActor () -> Bool = { true }
    }

    private var seek: ((Ask) -> Void)?
    /// Asked before the conversation listened, as both appear in the same update.
    private var waiting: Ask?

    func open(_ ask: Ask) {
        if let seek { seek(ask) } else { waiting = ask }
    }

    func listen(_ seek: @escaping (Ask) -> Void) {
        self.seek = seek
        if let waiting {
            self.waiting = nil
            seek(waiting)
        }
    }

    /// Whether opening with this line goes to it: not with nothing new, and not when a jump to a
    /// named message comes with the opening (search, a link, Mark as Unread's message).
    nonisolated static func opens(at line: NewLine?, returningTo item: Int? = nil, jump: MessageJump? = nil) -> Bool {
        guard let line, item == nil, jump == nil else { return false }
        return !line.isReturnPoint
    }
}
