import HermesKit
import SwiftUI

/// One sidebar row: avatar, name, preview and an unread count, with a dot on the avatar while the
/// agent works or needs you. As in Grok, the phone's list says when each chat was last active and
/// the Mac's sidebar doesn't. Compact, in the narrow window's rail, it's the avatar alone with the count as a
/// badge too. A pinned chat is a row only in a search and the rail (`PinnedTiles` otherwise), and
/// a search marks it with a pin. A Bot with a short role (`Contact.role`) shows it after its name
/// where it fits, and a snoozed chat says until when in place of its preview.
struct ContactRow: View {
    let contact: Contact
    /// Resolved members when `contact` is a room; empty for agents.
    let members: [Contact]
    var compact = false

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.chatShortcuts) private var shortcuts
    @Environment(\.pushSettings) private var push
    @ScaledMetric(relativeTo: .body) private var scaledAvatar: CGFloat = 44

    var body: some View {
        if compact {
            avatar
                .overlay(alignment: .bottomTrailing) {
                    // The number takes the badge's corner while ⌘ is held.
                    if let number = shortcuts[contact.id] {
                        ShortcutHint(number: number).offset(x: 12, y: 4)
                    } else {
                        AvatarBadge(contact: contact).offset(x: 6, y: 4)
                    }
                }
                .padding(.vertical, 4)
                // The name and the line under it show in a card on hover (`railHover`), not a tooltip.
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: SidebarSpeech.row(contact, preview: previewText, stamp: nil)))
        } else {
            row
        }
    }

    private var row: some View {
        HStack(alignment: dynamicTypeSize.isAccessibilitySize ? .top : .center, spacing: Self.gap) {
            avatar
            VStack(alignment: .leading, spacing: Self.lineGap) {
                // At accessibility text sizes the time moves under the name, so neither is cut short.
                let nameLine =
                    dynamicTypeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: Self.lineGap))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
                nameLine {
                    // The role is dropped before the name is cut short.
                    if let role = contact.role {
                        ViewThatFits(in: .horizontal) {
                            name(role: role)
                            name(role: nil)
                        }
                    } else {
                        name(role: nil)
                    }
                    #if os(iOS)
                        if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }
                        if let lastActive = contact.lastActive {
                            Text(Self.stamp(for: lastActive))
                                .scaledFont(size: 14)
                                .foregroundStyle(Theme.secondaryInk.opacity(0.75))
                        }
                    #endif
                }
                HStack(spacing: 8) {
                    Text(previewText)
                        .scaledFont(size: Self.previewSize)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1, accessibility: 3)
                    Spacer(minLength: 0)
                    ContactIndicator(
                        needsYou: false, unreadCount: contact.unreadCount, isMarkedUnread: contact.isMarkedUnread)
                }
                // The text's own height: the taller unread badge overhangs it rather than moving
                // the row when a count appears. At accessibility sizes the preview wraps instead.
                .frame(height: dynamicTypeSize.isAccessibilitySize ? nil : previewLineHeight)
            }
            if let number = shortcuts[contact.id] { ShortcutHint(number: number) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: SidebarSpeech.row(contact, preview: previewText, stamp: spokenStamp)))
        .accessibilityValue(Text(verbatim: spokenAlerts))
    }

    /// "Muted for 42 more minutes", or what its level lets through, after the row's name.
    private var spokenAlerts: String {
        guard let push, push.isQuiet(contact.id) else { return "" }
        return push.alerts(for: contact.id).summary() ?? ""
    }

    private func name(role: String?) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Text(contact.name)
                .scaledFont(size: Self.nameSize, weight: Self.nameWeight)
                .foregroundStyle(Theme.ink)
                .lineLimit(1, accessibility: 2)
            if contact.isPinned {
                Image(systemName: "pin.fill")
                    .scaledFont(size: Self.previewSize - 3)
                    .foregroundStyle(Theme.secondaryInk.opacity(0.75))
            }
            MutedMark(contact: contact, size: Self.previewSize - 3)
            if let role { RoleChip(role: role, size: Self.previewSize - 2) }
        }
    }

    /// The phone's list says when each chat was last active; the Mac's sidebar doesn't.
    private var spokenStamp: String? {
        #if os(iOS)
            contact.lastActive.map { Self.stamp(for: $0) }
        #else
            nil
        #endif
    }

    // Grok's phone list is roomier than the Mac's sidebar: larger type, more space around the avatar.
    #if os(iOS)
        private static let gap: CGFloat = 16
        private static let lineGap: CGFloat = 4
        private static let nameSize: CGFloat = 17
        private static let nameWeight: Font.Weight? = nil
        private static let previewSize: CGFloat = 15.5
        private static let previewLineHeight: CGFloat = 19
    #else
        private static let gap: CGFloat = 12
        private static let lineGap: CGFloat = 2
        private static let nameSize: CGFloat = 14
        private static let nameWeight: Font.Weight? = .medium
        private static let previewSize: CGFloat = 13
        private static let previewLineHeight: CGFloat = 16
    #endif

    /// One line of preview, grown in step with its text.
    private var previewLineHeight: CGFloat {
        Self.previewLineHeight * Theme.scaled(Self.previewSize, for: dynamicTypeSize) / Self.previewSize
    }

    @ViewBuilder private var avatar: some View {
        switch contact.kind {
        // The rail's badge has the corner, and shows the dot itself.
        case .agent: AgentAvatar(contact: contact, size: avatarSize, showsStatus: !compact)
        case .room: RoomAvatar(members: members, size: avatarSize, activity: compact ? .idle : contact.activity)
        }
    }

    /// iPhone rows and the Mac's rail keep the larger avatar; the Mac's rows have the name to go by.
    /// On iPhone it grows with the text, but only so far: the name needs the room more.
    private var avatarSize: CGFloat {
        #if os(macOS)
            compact ? 44 : 36
        #else
            min(scaledAvatar, 60)
        #endif
    }

    private var previewText: String { Self.previewText(for: contact) }

    /// The row's second line, which the rail's card shows too.
    static func previewText(for contact: Contact) -> String {
        if let until = contact.snoozedUntil { return SnoozeWording.line(until) }
        // Paused, unless it's answering you: a message still reaches a paused Bot.
        if contact.pausedSince != nil, contact.activity != .working {
            guard let preview = contact.preview, !preview.isEmpty else { return String(localized: "Paused") }
            return String(localized: "Paused · \(preview)")
        }
        if contact.activity == .working, contact.preview == nil { return String(localized: "Working…") }
        return contact.preview ?? ""
    }
}

/// What a Bot is for, in a few words, after its name. Quiet, so the name still leads.
struct RoleChip: View {
    let role: String
    let size: CGFloat

    var body: some View {
        Text(verbatim: role)
            .scaledFont(size: size)
            .foregroundStyle(Theme.secondaryInk)
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .overlay(Capsule().strokeBorder(Theme.border))
            .accessibilityHidden(true)
    }
}

/// The badge on an avatar that stands alone, in the rail: an amber dot
/// when the agent needs you, the unread count, a green dot while it works, or a plain dot when the
/// chat was marked unread (`UnreadMarks`). The count sends out the working ring meanwhile.
struct AvatarBadge: View {
    let contact: Contact

    var body: some View {
        switch UnreadMarks(contact, countBesideName: false).rim {
        case .needsYou:
            NeedsYouDot()
        case .count(let count):
            Text(count, format: .number)
                .scaledFont(size: 10.5, weight: .semibold)
                .foregroundStyle(Theme.primaryInk)
                .padding(.horizontal, 4)
                .zoomedFrame(minWidth: 18, minHeight: 18)
                .background(Capsule().fill(Theme.primary))
                .background {
                    if contact.activity == .working { WorkingPulse(color: Theme.online) }
                }
                .overlay(Capsule().strokeBorder(Theme.window, lineWidth: 2))
        case .working:
            WorkingDot()
        case .markedUnread:
            UnreadDot().overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
        case nil:
            EmptyView()
        }
    }
}

/// Marked unread, which has no count: Hermes keeps only that it's unread, not how much.
struct UnreadDot: View {
    /// The list's dot. A Mac pinned tile uses a smaller one, at the same ratio to its capsule.
    var size: CGFloat = 12

    var body: some View {
        Circle()
            .fill(Theme.primary)
            .zoomedFrame(width: size, height: size)
            .accessibilityElement()
            .accessibilityLabel(Text("Unread"))
    }
}

/// An agent is waiting on you. A dot, so the preview keeps its room.
struct NeedsYouDot: View {
    var size: CGFloat = 12

    var body: some View {
        Circle()
            .fill(Theme.needsYouInk)
            .zoomedFrame(width: size, height: size)
            .overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
            .accessibilityElement()
            .accessibilityLabel(Text("Needs you"))
    }
}

/// An agent is at work, the badge's form of `StatusDot`.
struct WorkingDot: View {
    var size: CGFloat = 12

    var body: some View {
        Circle()
            .fill(Theme.online)
            .background(WorkingPulse(color: Theme.online))
            .zoomedFrame(width: size, height: size)
            .overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
            .accessibilityElement()
            .accessibilityLabel(Text("Working"))
    }
}

/// A dot for "needs you", or else the unread count, or a plain dot for a chat marked unread: on a
/// row, and on a folded section for the rows it hides.
struct ContactIndicator: View {
    let needsYou: Bool
    let unreadCount: Int
    var isMarkedUnread = false
    /// The list's capsule. A Mac pinned tile passes a smaller one (`Metrics.macTile`).
    var metrics = Metrics.row

    var body: some View {
        if needsYou {
            NeedsYouDot()
        } else if unreadCount > 0 {
            Text(unreadCount, format: .number)
                .scaledFont(size: metrics.number, weight: .semibold)
                .foregroundStyle(Theme.primaryInk)
                .padding(.horizontal, metrics.horizontalPadding)
                .zoomedFrame(minWidth: metrics.capsule, minHeight: metrics.capsule)
                .background(Capsule().fill(Theme.primary))
                .accessibilityLabel(Text("\(unreadCount) unread"))
        } else if isMarkedUnread {
            UnreadDot(size: metrics.dot)
        }
    }

    /// How large the count and the marked-unread dot are drawn.
    struct Metrics {
        var number, capsule, horizontalPadding, dot: CGFloat

        /// The chat list, a folded section, and an iPhone pinned tile.
        static let row = Metrics(number: 11.5, capsule: 20, horizontalPadding: 6, dot: 12)
        /// A Mac pinned tile: 16 pt capsule, 10 pt number. The dot keeps the list's 12/20 ratio.
        static let macTile = Metrics(number: 10, capsule: 16, horizontalPadding: 5, dot: 12 * 16 / 20)
    }
}

extension ContactRow {
    /// "10:44 AM" today, "Yesterday", the weekday within the week, otherwise the date.
    nonisolated static func stamp(for date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) {
            return date.formatted(date: .omitted, time: .shortened)
        }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
            calendar.isDate(date, inSameDayAs: yesterday)
        {
            return String(localized: "Yesterday")
        }
        let days = calendar.dateComponents(
            [.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)
        ).day
        if let days, days < 7 {
            return date.formatted(.dateTime.weekday(.wide))
        }
        return date.formatted(.dateTime.day().month(.abbreviated))
    }
}
