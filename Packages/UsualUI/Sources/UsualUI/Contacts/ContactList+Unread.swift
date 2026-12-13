import HermesKit
import SwiftUI

/// The Unread filter, the unread pill and the Snoozed list.
extension ContactList {
    /// The Unread filter, which a search sets aside.
    var isFiltering: Bool { unreadOnly.wrappedValue && !isSearching }

    /// The snoozed chats, soonest back first. A search lists them with the rest; the rail has no
    /// heading to unfold them with.
    func snoozed(in matching: [Contact]) -> [Contact] {
        guard !isSearching, !compact else { return [] }
        return matching.filter { $0.snoozedUntil != nil }
            .sorted { ($0.snoozedUntil ?? .distantFuture) < ($1.snoozedUntil ?? .distantFuture) }
    }

    /// Pinned chats are tiles, except in the Mac's rail.
    func isTiles(_ block: SidebarBlock) -> Bool {
        #if os(macOS)
            block.isPinned && !compact
        #else
            block.isPinned
        #endif
    }

    /// The rows in order, for the unread pill: not tiles, and not in folded sections.
    func rows(of blocks: [SidebarBlock]) -> [Contact] {
        blocks.filter { !isTiles($0) && !isFolded($0) }.flatMap(\.contacts)
    }

    func setVisible(_ id: Contact.ID, _ isVisible: Bool) {
        if isVisible { visibleRows.insert(id) } else { visibleRows.remove(id) }
    }

    /// The Snoozed list's heading, which folds and unfolds it, with what it holds when folded.
    func snoozedHeading(_ snoozed: [Contact]) -> some View {
        SectionHeader(
            title: String(localized: "Snoozed"), block: SidebarBlock(section: nil, contacts: snoozed),
            isFolded: !showsSnoozed
        ) {
            withAnimation(.smooth(duration: 0.2)) { showsSnoozed.toggle() }
        } actions: {
            EmptyView()
        }
    }

    var filterBar: some View {
        UnreadFilterBar { withAnimation(.smooth(duration: 0.2)) { unreadOnly.wrappedValue = false } }
    }
}
