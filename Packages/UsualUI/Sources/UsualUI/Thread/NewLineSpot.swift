import HermesKit
import SwiftUI

/// Where a conversation's NEW line is drawn, so the chat can open at the first new message
/// (`ConversationScrollState.seekLine`). The line says so as it's laid out. An object nobody
/// observes, and the same one for the conversation's life: a kept chat is drawn again only when
/// what it shows changes.
@MainActor final class NewLineSpot {
    /// The row the line is drawn above, and its top in `space`.
    private(set) var row: Int?
    private(set) var top: CGFloat?
    /// Told when the line is laid out or moves.
    var moved: () -> Void = {}

    /// The conversation's content: on the Mac its hosting view, which the scroll view converts
    /// from; on iPhone the content itself.
    #if os(macOS)
        nonisolated static let space = ConversationPointer.space
    #else
        nonisolated static let space = FoldReveal.space
    #endif

    func laidOut(row: Int, top: CGFloat) {
        guard row != self.row || top != self.top else { return }
        self.row = row
        self.top = top
        moved()
    }

    /// The line above `row` went. A line drawn above another row since stays.
    func gone(row: Int) {
        guard row == self.row else { return }
        self.row = nil
        top = nil
    }

    /// The line's top, if it's drawn above `row`.
    func top(above row: Int?) -> CGFloat? {
        guard let row, row == self.row else { return nil }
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
    private var seek: ((Bool) -> Void)?
    /// Asked before the conversation listened, as both appear in the same update.
    private var waiting: Bool?

    /// Opens at the line. `running`: a reply is being written.
    func open(running: Bool) {
        if let seek { seek(running) } else { waiting = running }
    }

    func listen(_ seek: @escaping (Bool) -> Void) {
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
