import HermesKit
import SwiftUI

/// The sidebar's Unread filter: chats with something unread or waiting on you. The chat open
/// stays listed, so reading it doesn't pull it out from under you.
enum UnreadFilter {
    /// Where the filter is kept, on this device.
    static let key = "sidebarUnreadOnly"

    static func shows(_ contact: Contact, selection: Contact.ID?) -> Bool {
        contact.hasUnread || contact.activity == .needsYou || contact.id == selection
    }
}

/// Where the unread pill takes you: the unread rows out of sight, and the nearest of them below,
/// or if none is below, the nearest above.
struct UnreadJump: Equatable {
    let count: Int
    let target: Contact.ID
    let isBelow: Bool

    /// `rows` in order, of which those in `visible` are on screen. `nil` with nothing to show, or
    /// before any row has said it's on screen.
    static func find(rows: [Contact], visible: Set<Contact.ID>) -> UnreadJump? {
        let shown = rows.indices.filter { visible.contains(rows[$0].id) }
        guard let first = shown.first, let last = shown.last else { return nil }
        let hidden = rows.indices.filter { !visible.contains(rows[$0].id) && rows[$0].hasUnread }
        guard !hidden.isEmpty else { return nil }
        if let below = hidden.first(where: { $0 > last }) {
            return UnreadJump(count: hidden.count, target: rows[below].id, isBelow: true)
        }
        guard let above = hidden.last(where: { $0 < first }) else { return nil }
        return UnreadJump(count: hidden.count, target: rows[above].id, isBelow: false)
    }
}

/// "2 unread", floating over the sidebar while unread chats are scrolled out of sight. Tapping it
/// scrolls to the nearest. The rail has room for the arrow and the number only.
struct UnreadPill: View {
    let jump: UnreadJump
    var compact = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: jump.isBelow ? "arrow.down" : "arrow.up")
                    .zoomedFont(size: 11, weight: .semibold)
                label.zoomedFont(size: 12, weight: .medium)
            }
            .padding(.horizontal, 10)
            .zoomedFrame(height: 26)
            .contentShape(Capsule())
        }
        .buttonStyle(.clickable)
        .foregroundStyle(.white)
        .background(Theme.newPill, in: Capsule())
        .shadow(color: .black.opacity(0.15), radius: 6, y: 2)
        .accessibilityLabel(spoken)
        .accessibilityHint(Text("Scrolls to it"))
        .transition(.opacity.combined(with: .scale(scale: 0.9)))
    }

    private var label: Text {
        compact ? Text(jump.count, format: .number) : Text("\(jump.count) unread")
    }

    private var spoken: Text {
        jump.isBelow
            ? Text("^[\(jump.count) unread chat](inflect: true) below")
            : Text("^[\(jump.count) unread chat](inflect: true) above")
    }
}

/// Above the list while it shows unread chats only, with the way back to all of them.
struct UnreadFilterBar: View {
    let showAll: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Label("Unread only", systemImage: "line.3.horizontal.decrease.circle.fill")
                .scaledFont(size: Self.textSize)
                .foregroundStyle(Theme.secondaryInk)
            Spacer(minLength: 0)
            Button("Show All", action: showAll)
                .buttonStyle(.clickable(.borderless))
                .scaledFont(size: Self.textSize, weight: .medium)
        }
        #if os(macOS)
            .padding(.horizontal, 10)
        #endif
        .zoomedFrame(minHeight: 30)
        .accessibilityElement(children: .contain)
    }

    #if os(macOS)
        private static let textSize: CGFloat = 12
    #else
        private static let textSize: CGFloat = 15
    #endif
}
