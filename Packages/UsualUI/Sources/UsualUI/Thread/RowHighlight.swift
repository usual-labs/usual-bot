import SwiftUI

/// The message a jump went to (`highlightedItem`), said only to the row that shows it, by the
/// IDs of the items in it; every other row hears `nil` throughout. Read by every row, it ran
/// every message's body again as it was set and again as it faded: a third of a second each
/// time in a long chat, with every row built (December 2026).
struct RowHighlight: ViewModifier {
    let ids: ClosedRange<Int>?
    @Environment(\.highlightedItem) private var highlighted

    func body(content: Content) -> some View {
        content.environment(\.highlightedItem, Self.highlight(highlighted, in: ids))
    }

    nonisolated static func highlight(_ item: Int?, in ids: ClosedRange<Int>?) -> Int? {
        guard let item, ids?.contains(item) == true else { return nil }
        return item
    }
}
