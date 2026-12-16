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
