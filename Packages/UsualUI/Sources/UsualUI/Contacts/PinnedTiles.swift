import HermesKit
import SwiftUI
#if os(macOS)
    import AppKit
#endif

/// The pinned chats at the top of the sidebar, as in Grok: a large avatar over the name for each,
/// in centred rows, in the order you put them. A tile shows no preview, so its badge says what's
/// waiting. On the Mac a tile dragged onto another takes its place (`SidebarDropRules`).
struct PinnedTiles<Actions: View>: View {
    let contacts: [Contact]
    /// Every contact by ID, to draw a room's members.
    let byID: [Contact.ID: Contact]
    @Binding var selection: Contact.ID?
    #if os(macOS)
        /// The tile a chat is being dragged over.
        var dropTarget: Contact.ID?
        /// Where the tiles are, for the sidebar's drop layer.
        var geometry: SidebarDragGeometry?
    #endif
    /// A tile's context menu.
    @ViewBuilder let actions: (Contact) -> Actions
    #if os(iOS)
        /// The tile last touched, whose menu the row opens.
        @State private var pressed: Contact.ID?
    #endif

    var body: some View {
        let metrics = PinnedTile.Metrics.current
        let rows = TileRows(minWidth: metrics.minWidth, maxWidth: metrics.maxWidth, spacing: metrics.spacing) {
            ForEach(contacts) { contact in
                tile(contact)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Pinned"))
        #if os(iOS)
            // A List cell opens one context menu, the first it finds, so a menu on each tile gave
            // every tile the first one's and lifted the whole row. The row's one menu is the
            // pressed tile's, and its preview is that tile alone.
            rows.contextMenu {
                if let contact = contacts.first(where: { $0.id == pressed }) { actions(contact) }
            } preview: {
                if let contact = contacts.first(where: { $0.id == pressed }) {
                    let members = ContactList.members(of: contact, in: byID)
                    PinnedTile(contact: contact, members: members, isSelected: false) {}
                        .frame(width: metrics.maxWidth)
                }
            }
        #else
            rows
        #endif
    }

    @ViewBuilder private func tile(_ contact: Contact) -> some View {
        let members = ContactList.members(of: contact, in: byID)
        #if os(macOS)
            let isTarget = dropTarget == contact.id
        #else
            let isTarget = false
        #endif
        let tile = PinnedTile(
            contact: contact, members: members, isSelected: contact.id == selection || isTarget
        ) {
            selection = contact.id
        }
        #if os(macOS)
            tile
                .contextMenu { actions(contact) }
                .overlay {
                    SidebarDragSource(id: contact.id) {
                        AgentOrRoomAvatar(contact: contact, members: members, size: 32)
                    }
                }
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named(SidebarDragGeometry.space))
                } action: {
                    geometry?.pins[contact.id] = $0
                }
        #else
            tile.gesture(TouchDown { pressed = contact.id })
        #endif
    }
}

/// A Bot's or a room's picture. Its dot is in the tile's badge.
private struct AgentOrRoomAvatar: View {
    let contact: Contact
    let members: [Contact]
    let size: CGFloat

    var body: some View {
        switch contact.kind {
        case .agent: AgentAvatar(contact: contact, size: size, showsStatus: false)
        case .room: RoomAvatar(members: members, size: size)
        }
    }
}

struct PinnedTile: View {
    let contact: Contact
    let members: [Contact]
    let isSelected: Bool
    var metrics = Metrics.current
    let open: () -> Void
    @Environment(\.chatShortcuts) private var shortcuts
    /// The name line's width, and the width of the whole name with the unread mark, both at
    /// regular weight. The Mac puts the count beside the name only when those fit.
    @State private var lineWidth: CGFloat = 0
    @State private var neededWidth: CGFloat = 0

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 12)
        let number = shortcuts[contact.id]
        Button(action: open) {
            VStack(spacing: metrics.gap) {
                avatar.overlay(alignment: .bottomTrailing) {
                    // On the circle's edge, which is this far in from the avatar's corner. The
                    // number takes its place while ⌘ is held.
                    let inward = metrics.avatarSize * 0.146 - 9
                    if number == nil { rim.offset(x: -inward, y: -inward) }
                }
                caption
            }
            .padding(.horizontal, 4)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .overlay(alignment: .topTrailing) {
                if let number { ShortcutHint(number: number).padding(.top, 4).padding(.trailing, 6) }
            }
            #if os(macOS)
                // The phone pushes the chat, so nothing there stays selected.
                .background(isSelected ? Theme.selection : .clear, in: shape)
                .hoverHighlight(in: shape)
            #endif
            .contentShape(shape)
            #if os(iOS)
                .contentShape(.contextMenuPreview, shape)
            #endif
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: SidebarSpeech.row(contact, preview: "", stamp: nil)))
        }
        #if os(macOS)
            .buttonStyle(OpensOnPress(open: open))
        #else
            .buttonStyle(.clickable)
        #endif
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    /// The phone always puts the count beside the name. The Mac does too, unless the whole name
    /// and the count don't fit on the tile's line at regular weight.
    private var countBesideName: Bool {
        metrics.countBesideName && (metrics.nameGivesWayToCount || macCountFitsBeside)
    }

    private var macCountFitsBeside: Bool {
        lineWidth > 0 && neededWidth > 0 && neededWidth <= lineWidth + 0.5
    }

    private var marks: UnreadMarks { UnreadMarks(contact, countBesideName: countBesideName) }

    /// The name, and the unread mark beside it when that mark belongs there. On the phone a long
    /// name gives way; on the Mac the name stays whole and the count goes back to the rim.
    @ViewBuilder private var caption: some View {
        if metrics.nameGivesWayToCount {
            NameBesideMark {
                TileName(name: contact.name, size: metrics.nameSize, isBold: marks.nameIsBold)
                if marks.besideName != nil {
                    ContactIndicator(needsYou: false, unreadCount: contact.unreadCount, isMarkedUnread: true)
                }
            }
        } else {
            Group {
                if marks.besideName != nil {
                    NameBesideMark(nameSize: metrics.nameSize) {
                        TileName(name: contact.name, size: metrics.nameSize, isBold: marks.nameIsBold)
                        ContactIndicator(
                            needsYou: false, unreadCount: contact.unreadCount, isMarkedUnread: true,
                            metrics: .macTile)
                    }
                } else {
                    TileName(name: contact.name, size: metrics.nameSize, isBold: marks.nameIsBold)
                }
            }
            // The line's room is the tile's inner width, not the hugged name.
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) {
                $0.size.width
            } action: {
                lineWidth = $0
            }
            .background(alignment: .leading) {
                // The same faces the line draws, so a zoom or a text size measures as it lays out.
                HStack(spacing: NameBesideMark.gap) {
                    Text(verbatim: contact.name).scaledFont(size: metrics.nameSize).fixedSize()
                    if contact.hasUnread {
                        ContactIndicator(
                            needsYou: false, unreadCount: contact.unreadCount, isMarkedUnread: true,
                            metrics: .macTile)
                    }
                }
                .hidden()
                .fixedSize()
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.width
                } action: {
                    neededWidth = $0
                }
            }
        }
    }

    /// The phone's rim, and the Mac's when the count sits beside the name, keep only the status,
    /// larger, centred where the count badge was. A Mac name that can't share its line keeps the
    /// count on the rim, drawn larger with a thicker ring so it shows on a white picture.
    @ViewBuilder private var rim: some View {
        if metrics.nameGivesWayToCount {
            statusRim
        } else if contact.hasUnread, macCountFitsBeside {
            statusRim
        } else if contact.hasUnread {
            MacPinnedRimBadge(contact: contact)
        } else {
            AvatarBadge(contact: contact)
        }
    }

    /// Needs you or working, larger, and nothing else: the count is beside the name.
    @ViewBuilder private var statusRim: some View {
        switch marks.rim {
        case .needsYou: NeedsYouDot(size: 16).frame(width: 18, height: 18)
        case .working: WorkingDot(size: 16).frame(width: 18, height: 18)
        default: EmptyView()
        }
    }

    private var avatar: some View {
        AgentOrRoomAvatar(contact: contact, members: members, size: metrics.avatarSize)
    }

    /// Grok's sizes: the phone's tiles are much the larger. Tests lay out the phone's on the Mac.
    struct Metrics {
        var avatarSize, nameSize, gap, minWidth, maxWidth, spacing: CGFloat
        /// The picture's line art swallowed a count on its rim (`UnreadMarks`).
        var countBesideName: Bool
        /// The phone's tile: a long name is cut so the count stays whole. The Mac never cuts a
        /// name to make room; if they don't fit, the count stays on the rim.
        var nameGivesWayToCount: Bool

        static let phone = Metrics(
            avatarSize: 88, nameSize: 16, gap: 8, minWidth: 104, maxWidth: 140, spacing: 8, countBesideName: true,
            nameGivesWayToCount: true)
        static let mac = Metrics(
            avatarSize: 56, nameSize: 12, gap: 6, minWidth: 76, maxWidth: 94, spacing: 4, countBesideName: true,
            nameGivesWayToCount: false)
        #if os(iOS)
            static let current = phone
        #else
            static let current = mac
        #endif
    }
}

/// A Mac pinned tile's rim when the name can't share its line with the unread mark: the same
/// order as `AvatarBadge`, with a 20 pt count and a 3 pt ring in the window's colour so the
/// badge reads on a white picture. The rail keeps `AvatarBadge`.
private struct MacPinnedRimBadge: View {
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
                .zoomedFrame(minWidth: 20, minHeight: 20)
                .background(Capsule().fill(Theme.primary))
                .background {
                    if contact.activity == .working { WorkingPulse(color: Theme.online) }
                }
                .overlay(Capsule().strokeBorder(Theme.window, lineWidth: 3))
        case .working:
            WorkingDot()
        case .markedUnread:
            UnreadDot()
                .overlay(Circle().strokeBorder(Theme.window, lineWidth: 3))
        case nil:
            EmptyView()
        }
    }
}

/// A tile's name, semibold while unread only if the whole name fits so: a message arriving never
/// costs it letters. Otherwise it stays regular, cut as it would be read.
struct TileName: View {
    let name: String
    let size: CGFloat
    let isBold: Bool

    var body: some View {
        if isBold {
            ViewThatFits(in: .horizontal) {
                text(weight: .semibold).lineLimit(1)
                text(weight: nil)
            }
        } else {
            text(weight: nil)
        }
    }

    private func text(weight: Font.Weight?) -> some View {
        Text(name)
            .scaledFont(size: size, weight: weight)
            .foregroundStyle(Theme.ink)
            .lineLimit(1, accessibility: 2)
            .multilineTextAlignment(.center)
    }
}

/// A tile's name, and its unread mark 6 pt after it, centred together. The mark keeps its size and
/// the name gives way. The line is the name's height, so the taller count overhangs it rather than
/// make the tile taller, and a count coming or going moves nothing but the name, sideways.
struct NameBesideMark: Layout {
    static let gap: CGFloat = 6
    /// When set, the mark sits on the name's cap-height middle rather than the line box's middle.
    /// A Mac pinned tile passes its name size; the phone leaves this nil.
    var nameSize: CGFloat? = nil

    /// The name's width and where the name and the mark start, in `width`.
    static func columns(name: CGFloat, mark: CGFloat, in width: CGFloat) -> (
        name: CGFloat, nameX: CGFloat, markX: CGFloat
    ) {
        let fitted = max(0, min(name, width - gap - mark))
        let start = (width - fitted - gap - mark) / 2
        return (fitted, start, start + fitted + gap)
    }

    private func measure(_ subviews: Subviews, _ proposal: ProposedViewSize) -> (name: CGSize, mark: CGSize) {
        let mark = subviews.count > 1 ? subviews[1].sizeThatFits(.unspecified) : nil
        let taken = mark.map { Self.gap + $0.width } ?? 0
        let room = proposal.width.map { max(0, $0 - taken) }
        return (subviews[0].sizeThatFits(ProposedViewSize(width: room, height: proposal.height)), mark ?? .zero)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let (name, mark) = measure(subviews, proposal)
        return CGSize(width: subviews.count > 1 ? name.width + Self.gap + mark.width : name.width, height: name.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let (name, mark) = measure(subviews, ProposedViewSize(width: bounds.width, height: proposal.height))
        guard subviews.count > 1 else {
            subviews[0].place(
                at: CGPoint(x: bounds.midX, y: bounds.minY), anchor: .top, proposal: ProposedViewSize(name))
            return
        }
        let columns = Self.columns(name: name.width, mark: mark.width, in: bounds.width)
        subviews[0].place(
            at: CGPoint(x: bounds.minX + columns.nameX, y: bounds.minY), anchor: .topLeading,
            proposal: ProposedViewSize(width: columns.name, height: name.height))
        subviews[1].place(
            at: CGPoint(x: bounds.minX + columns.markX, y: markMidY(in: bounds, nameHeight: name.height)),
            anchor: .leading, proposal: ProposedViewSize(mark))
    }

    /// The name line's middle, or the cap-height middle when `nameSize` is set.
    private func markMidY(in bounds: CGRect, nameHeight: CGFloat) -> CGFloat {
        guard let nameSize else { return bounds.midY }
        return bounds.minY + Self.capHeightMid(nameHeight: nameHeight, nameSize: nameSize)
    }

    /// Where the cap-height middle sits below the top of a name line of `nameHeight`.
    /// SwiftUI's line is taller than the font's box; the extra is shared above and below, as
    /// AppKit shares a label's extra leading.
    static func capHeightMid(nameHeight: CGFloat, nameSize: CGFloat) -> CGFloat {
        #if os(macOS)
            let font = NSFont.systemFont(ofSize: nameSize)
            let box = font.ascender - font.descender
            let extra = max(0, nameHeight - box)
            let baseline = extra / 2 + font.ascender
            return baseline - font.capHeight / 2
        #else
            nameHeight / 2
        #endif
    }
}

#if os(iOS)
    /// Says when a finger comes down, and fails straight away, so the tile's button still gets
    /// the tap and the list the swipe. A SwiftUI gesture that watched the press kept a swipe that
    /// started on a tile from scrolling the list.
    private struct TouchDown: UIGestureRecognizerRepresentable {
        let action: () -> Void

        func makeUIGestureRecognizer(context: Context) -> Recognizer {
            let recognizer = Recognizer()
            recognizer.cancelsTouchesInView = false
            return recognizer
        }

        func updateUIGestureRecognizer(_ recognizer: Recognizer, context: Context) {
            recognizer.action = action
        }

        final class Recognizer: UIGestureRecognizer {
            var action: () -> Void = {}

            override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
                action()
                state = .failed
            }
        }
    }
#endif

/// Equal tiles in rows, each row centred. A row takes as many as fit at `minWidth`, and its tiles
/// then widen to share it, up to `maxWidth`.
struct TileRows: Layout {
    var minWidth: CGFloat
    var maxWidth: CGFloat
    var spacing: CGFloat

    /// How many tiles a row of `width` takes, out of `count`, and how wide each is.
    static func fit(
        _ count: Int, in width: CGFloat, minWidth: CGFloat, maxWidth: CGFloat, spacing: CGFloat
    ) -> (perRow: Int, tileWidth: CGFloat) {
        let fits = Int((width + spacing) / (minWidth + spacing))
        let perRow = max(1, min(count, fits))
        let shared = (width - CGFloat(perRow - 1) * spacing) / CGFloat(perRow)
        return (perRow, max(0, min(maxWidth, shared)))
    }

    private func measure(_ subviews: Subviews, in width: CGFloat) -> (perRow: Int, tile: CGSize) {
        let (perRow, tileWidth) = Self.fit(
            subviews.count, in: width, minWidth: minWidth, maxWidth: maxWidth, spacing: spacing)
        let height = subviews.map { $0.sizeThatFits(ProposedViewSize(width: tileWidth, height: nil)).height }.max()
        return (perRow, CGSize(width: tileWidth, height: height ?? 0))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        // Asked for its ideal size, one row.
        let ideal = CGFloat(subviews.count) * (maxWidth + spacing) - spacing
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? ideal
        let (perRow, tile) = measure(subviews, in: width)
        let rows = (subviews.count + perRow - 1) / perRow
        return CGSize(width: width, height: CGFloat(rows) * (tile.height + spacing) - spacing)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let (perRow, tile) = measure(subviews, in: bounds.width)
        for (index, subview) in subviews.enumerated() {
            let row = index / perRow
            let inRow = min(perRow, subviews.count - row * perRow)
            let rowWidth = CGFloat(inRow) * (tile.width + spacing) - spacing
            let x = bounds.midX - rowWidth / 2 + CGFloat(index % perRow) * (tile.width + spacing)
            let y = bounds.minY + CGFloat(row) * (tile.height + spacing)
            subview.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(tile))
        }
    }
}
